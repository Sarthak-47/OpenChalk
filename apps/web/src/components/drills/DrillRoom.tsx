"use client";

import Link from "next/link";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { AskForm, TutorSays } from "@/components/code/parts";
import { useHelp } from "@/components/code/useHelp";
import { Icon } from "@/components/Icon";
import { Md } from "@/components/Md";
import { postJson } from "@/lib/client";
import { drillById } from "@/lib/drills";
import { mark, question, shown } from "@/lib/drills/check";
import { LEVELS, type Ask, type Level, type Verdict } from "@/lib/drills/types";
import { Figure } from "./Figure";
import { WorkedOut } from "./WorkedOut";

interface Props {
  id: string;
  level: Level;
  number: number;
  /** The first number not asked yet, for each level. */
  fresh: number[];
  /** The last answers, right or not. */
  past: boolean[];
  /** In a mix: what comes after this one. */
  next?: string;
}

/** One kind of numerical: a question, its answers, and the way there. There is always another one. */
export function DrillRoom({ id, level: first, number: start, fresh, past, next }: Props) {
  const drill = drillById(id)!;
  const [at, setAt] = useState({ level: first, number: start });
  const [unused, setUnused] = useState(fresh);
  const [log, setLog] = useState(past);
  const made = useMemo(() => question(drill, at.level, at.number), [drill, at]);
  const [typed, setTyped] = useState<string[]>([]);
  const [verdicts, setVerdicts] = useState<Verdict[] | null>(null);
  const [hint, setHint] = useState(false);
  const [open, setOpen] = useState(false);
  const [counted, setCounted] = useState(false);
  const [error, setError] = useState("");
  const { help, ask, close } = useHelp("/api/numericals/help");
  const form = useRef<HTMLFormElement>(null), onward = useRef<HTMLButtonElement & HTMLAnchorElement>(null), said = useRef<HTMLElement>(null), board = useRef<HTMLDivElement>(null);

  const right = verdicts?.filter((v) => v.state === "right").length ?? 0, done = !!verdicts && right === made.asks.length;
  useEffect(() => {
    if (done) onward.current?.focus();
  }, [done]);
  useEffect(() => {
    if (open) board.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [open]);
  const asked = help?.title;
  useEffect(() => {
    if (asked) said.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [asked]);

  function turnTo(level: Level, number: number) {
    setAt({ level, number });
    setTyped([]);
    setVerdicts(null);
    setHint(false);
    setOpen(false);
    setCounted(false);
    close();
    const url = new URL(location.href);
    url.searchParams.set("level", String(level));
    url.searchParams.set("q", String(number));
    history.replaceState(history.state, "", url);
    form.current?.querySelector<HTMLElement>("input")?.focus({ preventScroll: true });
    scrollTo({ top: 0, behavior: "smooth" });
  }
  /** Only the first answer to a question counts. */
  function count(correct: boolean, helped: boolean) {
    if (counted) return;
    setCounted(true);
    setLog((l) => [...l, correct].slice(-10));
    setUnused((u) => u.map((n, i) => (i === at.level - 1 ? Math.max(n, at.number + 1) : n)));
    postJson("/api/numericals", { drill: id, ...at, correct, helped }).then(() => setError(""), (e) => setError((e as Error).message));
  }
  function check() {
    const all = made.asks.map((a, i) => mark(a, typed[i] ?? ""));
    setVerdicts(all);
    close();
    const missing = all.findIndex((v) => v.state === "unreadable");
    if (missing >= 0) form.current?.querySelectorAll<HTMLElement>("[data-ask]")[missing]?.querySelector<HTMLElement>("input")?.focus();
    // Something left out is no answer yet.
    else count(all.every((v) => v.state === "right"), hint || open);
  }
  function workOut() {
    setOpen(true);
    count(false, true);
  }
  const change = (i: number, v: string) => {
    setTyped((t) => made.asks.map((_, j) => (j === i ? v : t[j] ?? "")));
    setVerdicts((old) => old && old.map((x, j) => (j === i ? { state: "unreadable" } : x)));
  };
  const more = { drill: id, ...at, typed: made.asks.map((_, i) => typed[i] ?? "") };
  const wrong = verdicts?.some((v) => v.state === "wrong"), blank = verdicts?.some((v) => v.state === "unreadable" && v.why);
  const run = log.length - 1 - log.lastIndexOf(false);
  const answer = help && <TutorSays help={help} close={close} box={said} reading="the question" />;
  return (
    <main className="lab drill" id="main" tabIndex={-1}>
      <section className="lab-side" aria-label="The question">
        <div className="row between">
          <div className="segmented" role="group" aria-label="Level">
            {LEVELS.map((l, i) => <button key={l} aria-pressed={at.level === i + 1} onClick={() => turnTo((i + 1) as Level, unused[i])}>{l}</button>)}
          </div>
          <span className="muted small">Question {at.number}</span>
        </div>
        <div className="drill-ask">
          <Md text={made.question} />
          {made.figure && <Figure figure={made.figure} />}
        </div>
        {hint ? <div className="notice"><b>The idea</b><Md text={made.idea} /></div> : !open && !done && <div className="row"><button onClick={() => setHint(true)}>Give me a hint</button></div>}
      </section>

      <div className="lab-main">
        <form className="drill-form" ref={form} noValidate onSubmit={(e) => {
          e.preventDefault();
          check();
        }}>
          {made.asks.map((a, i) => <Field key={`${at.level}-${at.number}-${i}`} ask={a} value={typed[i] ?? ""} verdict={verdicts?.[i]} answer={open} onChange={(v) => change(i, v)} />)}
          <div className="row">
            {!done && <button className="primary" type="submit"><Icon name="check" /> {counted ? "Check again" : "Check"}</button>}
            {done && (next
              ? <Link ref={onward} className="btn primary" href={`/numericals/${next}?mix=1`}>Next <Icon name="arrow" /></Link>
              : <button ref={onward} className="primary" type="button" onClick={() => turnTo(at.level, unused[at.level - 1])}>Another one <Icon name="arrow" /></button>)}
            {!open && <button type="button" onClick={workOut}><Icon name="live" /> Work it out on the board</button>}
            {counted && !done && (next
              ? <Link className="btn ghost" href={`/numericals/${next}?mix=1`}>Next <Icon name="arrow" /></Link>
              : <button className="ghost" type="button" onClick={() => turnTo(at.level, unused[at.level - 1])}>Another one <Icon name="arrow" /></button>)}
          </div>
        </form>
        <div className="drill-said" role="status">
          {done && <p><b className="yes">Right{made.asks.length > 1 ? `, all ${made.asks.length}` : ""}.</b>{open || hint ? " That one had help, so do another without." : run > 1 ? ` ${run} in a row.` : ""}</p>}
          {wrong && <p><b>{right ? `${right} of ${made.asks.length} right.` : "Not yet."}</b> Change what is marked and check again{open ? "" : ", or see it on the board"}.</p>}
          {blank && !wrong && <p>Fill in the marked ones first.</p>}
        </div>
        {done && run >= 2 && at.level < 3 && !open && !hint && !next && <p><button onClick={() => turnTo((at.level + 1) as Level, unused[at.level])}>Go up to {LEVELS[at.level as 1 | 2]}</button></p>}
        {wrong && !open && <p><button disabled={help?.busy} onClick={() => void ask("Where yours goes wrong", () => ({ ...more, kind: "wrong" }))}><Icon name="chat" /> Where does mine go wrong?</button></p>}
        {error && <p className="notice bad" role="alert">{error}</p>}
        {open && <div ref={board}><WorkedOut key={`${at.level}-${at.number}`} steps={made.steps} onAsk={(step) => void ask(`Why “${made.steps[step].title}”?`, () => ({ ...more, kind: "step", step }))} /></div>}
        {answer}
        {(open || verdicts) && <AskForm about="Ask about this question" onAsk={(q) => void ask(q, () => ({ ...more, kind: "ask", question: q, ...(open && { step: made.steps.length - 1 }) }))} />}
        {log.length > 0 && <p className="drill-log small muted" aria-label={`Your last ${log.length}: ${log.filter(Boolean).length} right`}>Last {log.length === 1 ? "one" : log.length} {log.map((ok, i) => <i key={i} className={ok ? "ok" : "no"}><Icon name={ok ? "check" : "cross"} /></i>)}</p>}
      </div>
    </main>
  );
}

function Field({ ask, value, verdict, answer, onChange }: { ask: Ask; value: string; verdict?: Verdict; answer: boolean; onChange: (v: string) => void }) {
  const id = useId(), state = verdict?.state === "right" ? "ok" : verdict?.state === "wrong" ? "no" : verdict?.why ? "blank" : undefined;
  const form = ask.kind === "number" ? (ask.decimals ? `${ask.decimals} decimal${ask.decimals === 1 ? "" : "s"}` : "") : ask.kind === "text" ? `like ${ask.form}` : ask.kind === "logic" ? `like ${ask.names[0]}'${ask.names[1]} + ${ask.names.at(-1)}` : "";
  const notes = `${id}-note`;
  return (
    <div className="drill-field" data-ask data-state={state} role={ask.kind === "choice" ? "group" : undefined} aria-labelledby={ask.kind === "choice" ? `${id}-name` : undefined}>
      <div className="row between">
        {ask.kind === "choice" ? <b id={`${id}-name`}><Md inline text={ask.label} /></b> : <label htmlFor={id}><Md inline text={ask.label} /></label>}
        {form && <span className="small muted" id={`${id}-form`}>{form}</span>}
      </div>
      {ask.kind === "choice" ? (
        <div className="segmented">{ask.options.map((o) => <button key={o} type="button" aria-pressed={value === o} onClick={() => onChange(o)}>{o}</button>)}</div>
      ) : (
        <div className="drill-in">
          <input id={id} value={value} onChange={(e) => onChange(e.target.value)} autoComplete="off" autoCapitalize="off" spellCheck={false} inputMode={ask.kind === "number" && ask.unit ? "decimal" : undefined} maxLength={500} aria-invalid={state === "no" || undefined} aria-describedby={`${id}-form ${notes}`} />
          {ask.kind === "number" && ask.unit && <span className="muted">{ask.unit}</span>}
          {(state === "ok" || state === "no") && <Icon name={state === "ok" ? "check" : "cross"} />}
        </div>
      )}
      <div id={notes} className="drill-note">
        {state === "ok" && <span className="sr-only">Right</span>}
        {state === "no" && <Md text={verdict!.why ?? "Not right."} />}
        {state === "blank" && <p>{verdict!.why}</p>}
        {answer && state !== "ok" && <p>Answer: <b><Md inline text={shown(ask)} /></b></p>}
      </div>
    </div>
  );
}
