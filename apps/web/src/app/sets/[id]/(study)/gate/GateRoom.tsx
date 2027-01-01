"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Cite } from "@/components/Cite";
import { useGenerate } from "@/components/Generate";
import { Icon } from "@/components/Icon";
import { Md } from "@/components/Md";
import { NeedSources, PageHead } from "@/components/PageHead";
import { postJson } from "@/lib/client";
import { answered, KIND, markOne, marks, minutesFor, readNumber, SIZES, tactics, totals, type Answers, type GateQuestion, type GateView, type Given } from "@/lib/gate-shared";
import { WEBSITE } from "@/lib/edition";
import { useLocal } from "@/lib/useLocal";

const clock = (ms: number) => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(s / 3600);
  const mm = String(Math.floor((s % 3600) / 60)).padStart(h ? 2 : 1, "0");
  return `${h ? `${h}:` : ""}${mm}:${String(s % 60).padStart(2, "0")}`;
};
const long = (min: number) => (min < 60 ? `${min} minutes` : `${Math.floor(min / 60)} h${min % 60 ? ` ${min % 60} min` : ""}`);

export function GateRoom({ setId, initial, hasSources }: { setId: string; initial: GateView | null; hasSources: boolean }) {
  const [paper, setPaper] = useState(initial);
  const [setup, setSetup] = useState(!initial);
  const [size, setSize] = useState<number>(20);
  const [error, setError] = useState("");
  const gen = useGenerate<GateView>(setId, "gate");

  async function again() {
    setError("");
    try {
      setPaper(await postJson<GateView>(`/api/sets/${setId}/gate`, { action: "again", generatedAt: paper!.generatedAt }));
    } catch (e) {
      setError((e as Error).message);
    }
  }

  return (
    <>
      <PageHead title="GATE-style paper" sub="One right answer, several right answers, or a number to type. Some wrong answers cost marks, as in the real one.">
        {paper?.done && !setup && !gen.busy && <><button onClick={() => void again()}>Sit it again</button><button onClick={() => setSetup(true)}>New paper</button></>}
      </PageHead>
      <div className="read stack">
        {!hasSources && !paper && <NeedSources setId={setId} what="The questions come" />}
        {hasSources && setup && !gen.busy && (
          <form
            className="card stack"
            onSubmit={async (e) => {
              e.preventDefault();
              const made = await gen.run({ kind: "gate", count: size });
              if (!made) return;
              setPaper(made);
              setSetup(false);
            }}
          >
            <div className="row">
              <div className="segmented" role="group" aria-label="How many questions">
                {SIZES.map((n) => <button key={n} type="button" aria-pressed={size === n} onClick={() => setSize(n)}>{n}</button>)}
              </div>
              <span>questions in {long(minutesFor(size))}</span>
            </div>
            <p className="small muted">The same time for each question as in the real paper, which has 65 in 3 hours. These are on your subject only, without General Aptitude. Every answer is worked out twice before a question gets in.{!WEBSITE && ` With a model on your own computer, setting this one takes about ${Math.ceil(size / 3)} minutes. You can do something else here meanwhile.`}</p>
            <div className="row">
              <button className="primary">Set the paper</button>
              {paper && <button type="button" className="ghost" onClick={() => setSetup(false)}>Back to the last one</button>}
            </div>
          </form>
        )}
        {gen.status}
        {error && <p className="notice bad small" role="alert">{error}</p>}
        {paper && !setup && !gen.busy && (paper.done ? <Marked key={paper.generatedAt} setId={setId} paper={paper} done={paper.done} /> : <Sitting key={paper.generatedAt} setId={setId} paper={paper} onDone={setPaper} />)}
      </div>
    </>
  );
}

/* ---------- sitting the paper ---------- */

function Sitting({ setId, paper, onDone }: { setId: string; paper: GateView; onDone: (v: GateView) => void }) {
  const key = `openchalk:gate:${setId}:${paper.generatedAt}`;
  const [startedAt, setStartedAt] = useLocal<number | null>(`${key}:start`, null);
  const [answers, setAnswers] = useLocal<Answers>(`${key}:answers`, {});
  const [at, setAt] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const deadline = (startedAt ?? 0) + paper.minutes * 60_000;
  const head = useRef<HTMLDivElement>(null);

  async function handIn() {
    if (busy || !startedAt) return;
    setBusy(true);
    setError("");
    try {
      const marked = await postJson<GateView>(`/api/sets/${setId}/gate`, { action: "handin", generatedAt: paper.generatedAt, answers, seconds: Math.round((Date.now() - startedAt) / 1000) });
      localStorage.removeItem(`${key}:start`);
      localStorage.removeItem(`${key}:answers`);
      onDone(marked);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  // The clock goes on through a reload, and hands the paper in when time is up.
  const timeUp = useRef<() => void>(() => {});
  useEffect(() => {
    timeUp.current = () => void handIn();
  });
  useEffect(() => {
    if (!startedAt) return;
    const t = setInterval(() => {
      setNow(Date.now());
      if (Date.now() >= deadline) {
        clearInterval(t);
        timeUp.current();
      }
    }, 1000);
    return () => clearInterval(t);
  }, [startedAt, deadline]);

  const total = paper.questions.reduce((n, q) => n + q.marks, 0);
  if (!startedAt)
    return (
      <div className="card stack">
        <p>Your paper is ready: {paper.questions.length} questions, {total} marks, {long(paper.minutes)}. Put your notes away. A calculator is fine.</p>
        <ul className="small">
          {(["one", "many", "number"] as const).filter((k) => paper.questions.some((q) => q.type === k)).map((k) => <li key={k}><b>{KIND[k].label}.</b> {k === "one" ? "A wrong answer costs a third of the question's marks." : k === "many" ? "Full marks for all of the right ones and no other. Nothing lost when wrong." : "Nothing lost when wrong."}</li>)}
          <li>Tick <b>Not sure</b> when you guess. Afterwards you see whether guessing paid.</li>
        </ul>
        <p><button className="primary" onClick={() => { setNow(Date.now()); setStartedAt(Date.now()); }}>Start the clock</button></p>
      </div>
    );

  const q = paper.questions[at];
  const a = answers[q.id] ?? {};
  const put = (to: Given) => setAnswers({ ...answers, [q.id]: { ...a, ...to } });
  const go = (i: number) => {
    setAt(i);
    head.current?.scrollIntoView({ block: "nearest" });
  };
  const empty = paper.questions.filter((x) => !answered(x.type, answers[x.id])).length;
  const left = deadline - now;
  const odd = q.type === "number" && Boolean(a.typed?.trim()) && readNumber(a.typed) === null;

  return (
    <div className="stack gate">
      <div className="row between bar" ref={head}>
        <span className={`nums left ${left < 5 * 60_000 ? "warn" : ""}`} role="timer">{clock(left)} left</span>
        <button disabled={busy} onClick={() => { if (confirm(empty ? `Hand in with ${empty} question${empty === 1 ? "" : "s"} empty? You cannot go back.` : "Hand in your paper? You cannot go back.")) void handIn(); }}>{busy && <span className="spinner" />} Hand in</button>
      </div>
      {error && <p className="notice bad small" role="alert">{error} Your answers are kept. Press Hand in again.</p>}
      <nav className="qnav" aria-label="Questions">
        {paper.questions.map((x, i) => {
          const g = answers[x.id];
          const done = answered(x.type, g);
          return <button key={x.id} type="button" className={`${done ? "done" : ""} ${g?.unsure ? "unsure" : ""}`} aria-current={i === at ? "true" : undefined} aria-label={`Question ${i + 1}, ${done ? "answered" : "empty"}${g?.unsure ? ", not sure" : ""}`} onClick={() => go(i)}>{i + 1}</button>;
        })}
      </nav>
      <section className="paper stack">
        <div className="row between top">
          <h2>Question {at + 1}</h2>
          <span className="marks">{q.marks} mark{q.marks === 1 ? "" : "s"}</span>
        </div>
        <Md className="ask" text={q.question} />
        <p className="small muted">{KIND[q.type].label}. {KIND[q.type].rule(q.marks)}.</p>
        {q.options ? (
          <fieldset className="stack tight" key={q.id}>
            <legend className="sr-only">{KIND[q.type].label}</legend>
            {q.options.map((o, i) => (
              <label key={i} className="option">
                <input
                  type={q.type === "one" ? "radio" : "checkbox"}
                  name={q.id}
                  checked={a.picked?.includes(i) ?? false}
                  onChange={(e) => put({ picked: q.type === "one" ? [i] : e.target.checked ? [...(a.picked ?? []), i].sort() : (a.picked ?? []).filter((x) => x !== i) })}
                />
                <span className="letter">{"ABCD"[i]}</span> <Md text={o} inline />
              </label>
            ))}
          </fieldset>
        ) : (
          <div>
            <label htmlFor={`n-${q.id}`}>Your answer{q.unit ? ` in ${q.unit}` : ""}, {q.decimals ? `to ${q.decimals} decimals` : "a whole number"}</label>
            <input id={`n-${q.id}`} key={q.id} inputMode="text" autoComplete="off" value={a.typed ?? ""} maxLength={40} style={{ maxWidth: 220 }} aria-invalid={odd} onChange={(e) => put({ typed: e.target.value })} />
            {odd && <p className="small" role="status" style={{ marginTop: 6 }}>Only the number, such as 12.5 or 3e-2.</p>}
          </div>
        )}
        <div className="row between">
          <label className="check"><input type="checkbox" checked={a.unsure ?? false} onChange={(e) => put({ unsure: e.target.checked })} /> Not sure</label>
          {(a.picked?.length || a.typed) ? <button type="button" className="ghost" onClick={() => put({ picked: undefined, typed: undefined })}>Clear answer</button> : null}
        </div>
      </section>
      <div className="row between">
        <button type="button" disabled={at === 0} onClick={() => go(at - 1)}>Back</button>
        {at < paper.questions.length - 1 ? <button type="button" className="primary" onClick={() => go(at + 1)}>Next</button> : <span className="muted small">That was the last one. {empty ? `${empty} still empty.` : "All answered."}</span>}
      </div>
    </div>
  );
}

/* ---------- the marked paper ---------- */

function Marked({ setId, paper, done }: { setId: string; paper: GateView; done: NonNullable<GateView["done"]> }) {
  const t = totals(done.questions, done.answers);
  const [show, setShow] = useState<"missed" | "all">(t.right < done.questions.length ? "missed" : "all");
  const advice = tactics(t);
  const list = done.questions.map((q, i) => ({ q, n: i + 1, ...markOne(q, done.answers[q.id]) })).filter((x) => show === "all" || x.outcome !== "right");
  return (
    <div className="stack">
      <div className="row">
        <span className="score">{marks(t.score)}/{t.of}</span>
        <span>{Math.round((Math.max(0, t.score) / t.of) * 100)}%, in {Math.max(1, Math.round(done.seconds / 60))} of {paper.minutes} minutes</span>
      </div>
      <div className="figures">
        <div className="figure"><b>{t.right}</b><span>right, {marks(t.gained)} marks</span></div>
        <div className="figure"><b>{t.wrong}</b><span>wrong{t.lost ? `, ${marks(t.lost)} marks lost` : ", nothing lost"}</span></div>
        <div className="figure"><b>{t.blank}</b><span>left empty</span></div>
      </div>
      {advice.length > 0 && <section className="card"><h2>For next time</h2><ul>{advice.map((x) => <li key={x}>{x}</li>)}</ul></section>}
      {t.wrong > 0 && <p className="small">{done.cardsAdded > 0 && `${done.cardsAdded} flashcard${done.cardsAdded === 1 ? "" : "s"} made from what went wrong. `}<Link href={`/sets/${setId}/mistakes`}>Say why each one went wrong</Link></p>}
      <div className="segmented" role="group" aria-label="Which questions">
        <button aria-pressed={show === "missed"} onClick={() => setShow("missed")}>To go over ({done.questions.length - t.right})</button>
        <button aria-pressed={show === "all"} onClick={() => setShow("all")}>All ({done.questions.length})</button>
      </div>
      {list.length === 0 && <p className="muted">Nothing to go over. Every answer was right.</p>}
      {list.map((x) => <Gone key={x.q.id} {...x} given={done.answers[x.q.id]} />)}
    </div>
  );
}

function Gone({ q, n, outcome, got, given }: { q: GateQuestion; n: number; outcome: string; got: number; given?: Given }) {
  const tone = outcome === "right" ? "ok" : outcome === "wrong" ? "bad" : "";
  return (
    <article className="card stack tight">
      <div className="row between">
        <h3 style={{ margin: 0 }}>Question {n}</h3>
        <span className={`badge ${tone}`}>{outcome === "blank" ? "Left empty" : `${outcome === "right" ? "Right" : "Wrong"}, ${got > 0 ? "+" : ""}${marks(got)}`}{given?.unsure && ", not sure"}</span>
      </div>
      <Md text={q.question} />
      {q.type === "number" ? (
        <>
          <p>{outcome !== "blank" && <>You wrote {given!.typed}. </>}The answer is <b>{q.answer}{q.unit && ` ${q.unit}`}</b>{q.low < q.high && <span className="muted">, {Number(q.low.toPrecision(5))} to {Number(q.high.toPrecision(5))} counts as right</span>}.</p>
          <details><summary>Show the working</summary><Md text={q.working} /></details>
        </>
      ) : (
        <ul className="lines">
          {q.options.map((o, i) => {
            const right = q.answers.includes(i);
            const picked = given?.picked?.includes(i) ?? false;
            return (
              <li key={i}>
                <details open={right || picked}>
                  <summary><span className="letter">{"ABCD"[i]}</span> <Md text={o} inline /> {right && <span className="badge ok"><Icon name="check" /> Right</span>} {picked && <span className={`badge ${right ? "ok" : "bad"}`}>You chose this</span>}</summary>
                  <Md text={q.explanations[i]} />
                </details>
              </li>
            );
          })}
        </ul>
      )}
      <Cite c={q.citation} />
    </article>
  );
}
