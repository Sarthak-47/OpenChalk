"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { Composer } from "@/components/Composer";
import { Icon } from "@/components/Icon";
import { Md } from "@/components/Md";
import { PhotoInput } from "@/components/PhotoInput";
import { TopBar } from "@/components/TopBar";
import { plainProblem, postJson, readNdjson } from "@/lib/client";
import type { AnswerVerdict, Solution, WorkCheck } from "@/lib/solve";
import type { WorkState } from "@/lib/solve-chat";
import { chatApi } from "@/lib/useChats";
import { useLocal } from "@/lib/useLocal";
import { Answer } from "./Answer";
import { useChat, type ChatProps } from "./ChatView";

/**
 * One problem and the student's working on it, marked line by line. The
 * solution is computed and checked first, then shown one step at a time.
 */
export function SolveChat({ work: kept, ...props }: ChatProps & { work: WorkState }) {
  const { setId, subject, thread, title, engine } = props;
  const [write] = useLocal("openchalk:write", false);
  const [voice] = useLocal("openchalk:voice", false);
  const chat = useChat({ ...props, write });
  const [work, setWork] = useState(kept);
  const [typing, setTyping] = useState(!kept.check);
  const [draft, setDraft] = useState(kept.working);
  const [photo, setPhoto] = useState<string | null>(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [answer, setAnswer] = useState("");
  const [verdict, setVerdict] = useState<AnswerVerdict | null>(null);
  const abort = useRef<AbortController | null>(null);
  const { solution: sol, check } = work;
  const shown = work.shown ?? 0;

  function keep(change: Partial<WorkState>, from = work): WorkState {
    const next = { ...from, ...change };
    setWork(next);
    void postJson(`${chatApi({ setId, thread })}/work`, next, "PUT").catch((e: Error) => setError(e.message));
    return next;
  }

  async function run(what: string, job: (signal: AbortSignal) => Promise<void>) {
    const ctl = new AbortController();
    abort.current = ctl;
    setBusy(what);
    setError("");
    try {
      await job(ctl.signal);
    } catch (e) {
      if (!ctl.signal.aborted) setError(plainProblem(e));
    } finally {
      if (abort.current === ctl) setBusy("");
    }
  }

  const mark = async (from: WorkState, solution: Solution, signal: AbortSignal, working: string, image?: string) => {
    setBusy("Reading your working…");
    const r = await postJson<{ check: WorkCheck; working: string }>(`/api/sets/${setId}/solve`, { action: "working", solution, working, image }, "POST", signal);
    keep({ check: r.check, working: r.working }, from);
    setDraft(r.working);
    setPhoto(null);
    setTyping(false);
  };

  const setUp = () => run("Setting it up…", async (signal) => {
    const res = await fetch(`/api/sets/${setId}/solve`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "solve", problem: work.problem.slice(0, 6000), progress: true }), signal });
    const r = await readNdjson<{ solution: Solution }>(res, (o) => setBusy(String(o.message ?? "")));
    const next = keep({ solution: r.solution });
    if (work.working.trim() && !work.check) await mark(next, r.solution, signal, work.working);
  });

  useEffect(() => {
    if (sol) return;
    const t = setTimeout(() => void setUp(), 0);
    return () => {
      clearTimeout(t);
      abort.current?.abort();
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- once, when the chat is opened

  const checkAnswer = () => run("Checking…", async () => {
    if (!sol) return;
    const v = await postJson<AnswerVerdict>(`/api/sets/${setId}/solve`, { action: "answer", solution: sol, answer });
    setVerdict(v);
    // What could not be checked says nothing about the student.
    if (!v.unsure) await postJson(`/api/sets/${setId}/attempts`, {
      activity: "solve",
      question: sol.problem,
      correct: v.ok,
      given: answer,
      mistake: v.ok ? undefined : { front: sol.problem, back: `${sol.concept}\n\nAnswer: ${sol.answer}`, tag: "numerical" },
    }).catch(() => {});
    if (v.ok) keep({ shown: sol.steps.length + 2 });
  });

  const about = () => [
    `Problem: ${work.problem.slice(0, 4000)}`,
    sol && `${sol.verified ? "Checked" : "Reference"} solution, for you only. Do not give its result away:\n${sol.steps.map((s, i) => `${i + 1}. ${s.title}: ${s.explain}${s.result ? ` = ${s.result}` : ""}`).join("\n")}\nAnswer: ${sol.answer}`.slice(0, 4500),
    check && `The student's working, marked:\n${check.lines.map((l, i) => `${i + 1}. ${l.line} (${l.ok ? "right" : `wrong: ${l.issue}`})`).join("\n")}`.slice(0, 3000),
  ].filter(Boolean).join("\n\n");
  const bad = check?.lines.findIndex((l) => !l.ok) ?? -1;
  const ask = (text: string, again = false) => void chat.ask(text, { again, about: about() });
  const fix = () => ask(`Fix it with me. In my line ${bad + 1} I wrote: ${check!.lines[bad].line}`);

  const [first, ...later] = chat.turns;
  const beside = check && first;
  const right = check?.lines.filter((l) => l.ok).length ?? 0;
  const steps = sol ? sol.steps.slice(0, Math.max(0, shown - 1)) : [];
  const allShown = sol ? shown >= sol.steps.length + 1 : false;
  const turn = (t: typeof first) => (
    <div key={t.id} className="exchange">
      {t.user && <div className="me"><div>{t.user}</div></div>}
      {(t.live || t.events || t.text) && <Answer turn={t} voice={voice} tts={engine.tts} cut={t === chat.turns.at(-1) ? chat.cut : undefined} />}
      {!t.live && (t.error || (!t.events && !t.text)) && t === chat.turns.at(-1) && (
        <div className="notice small row" style={{ marginBottom: 20 }}><span className="grow">{t.error ?? "This question has no answer yet."}</span><button onClick={() => ask(t.user, true)}>Answer it</button></div>
      )}
    </div>
  );

  return (
    <main className="chat" id="main">
      <TopBar set={{ id: setId, title: subject }} title={title}>
        <Link className="btn" href={`/sets/${setId}/solve`}><Icon name="plus" /><span className="btn-label">Another problem</span><span className="sr-only">Start another problem</span></Link>
      </TopBar>
      <div className="log wide">
        <Md className="problem" text={work.problem} />
        {busy && <p className="notice small" aria-live="polite" style={{ marginBottom: 18 }}><span className="spinner" /> {busy}</p>}
        {error && <div className="notice bad small row" role="alert" style={{ marginBottom: 18 }}><span className="grow">{error} {/reach|key|model|Ollama/i.test(error) && <Link href="/settings">Open Settings</Link>}</span>{!sol && !busy && <button onClick={() => void setUp()}>Try again</button>}</div>}

        <div className="marked">
          <section aria-label="Your working">
            {typing || !check ? (
              <form onSubmit={(e) => { e.preventDefault(); if (sol) void run("Reading your working…", (s) => mark(work, sol, s, draft, photo ?? undefined)); }}>
                <div className="squared blank"><textarea aria-label="Your working" value={draft} maxLength={8000} onChange={(e) => setDraft(e.target.value)} placeholder="Your working, one line for each step" /></div>
                <div className="replies" style={{ marginTop: 12 }}>
                  <button className="primary" disabled={!sol || !!busy || (!draft.trim() && !photo)}>Check my working</button>
                  <PhotoInput onChange={setPhoto} label="Photo of my working" />
                  {check && <button type="button" className="ghost" onClick={() => { setDraft(work.working); setTyping(false); }}>Cancel</button>}
                </div>
              </form>
            ) : (
              <>
                <div className="squared">
                  <ol>
                    {check.lines.map((l, i) => (
                      <li key={i}>
                        <svg className={l.ok ? "right" : ""} viewBox="0 0 32 32" role="img" aria-label={l.ok ? "Right" : "Wrong"} style={{ "--i": i } as CSSProperties}>
                          <path pathLength={1} d={l.ok ? "M5 18c3 3 4 5 6 8C15 16 20 9 28 4" : "M7 7c6 6 11 12 18 19M25 6C18 13 13 19 6 26"} />
                        </svg>
                        <div><Md text={l.line} inline />{!l.ok && l.issue && <small><Md text={l.issue} inline /></small>}</div>
                      </li>
                    ))}
                  </ol>
                  <p className={`tally ${bad < 0 ? "all" : ""}`}><span>{bad < 0 ? "Every line checks out" : `Line ${bad + 1} is the one to look at`}</span><span>{right}/{check.lines.length}</span></p>
                </div>
                <div className="replies" style={{ marginTop: 12 }}><button disabled={!!busy} onClick={() => setTyping(true)}><Icon name="solve" /> Change my working</button></div>
              </>
            )}
          </section>
          <section aria-label="Help">
            {beside ? turn(first) : check && bad >= 0 ? (
              <div className="slate hint">
                <p><Md text={check.hint || "Look at the first cross again."} inline /></p>
                <button disabled={chat.busy} onClick={fix}>Fix it with me</button>
              </div>
            ) : sol ? (
              <Givens sol={sol} fresh={shown === 0 && !verdict} />
            ) : (
              <p className="muted">{busy ? "The solution is worked out and checked first, so your working can be marked against it. You can write yours meanwhile." : "The solution is not worked out yet."}</p>
            )}
          </section>
        </div>

        {sol && (
          <section style={{ marginBottom: 30 }}>
            {(beside || (check && bad >= 0)) && <details style={{ marginBottom: 14 }}><summary>What the problem gives</summary><div style={{ marginTop: 10 }}><Givens sol={sol} fresh={false} /></div></details>}
            <ol className="steps">
              {shown >= 1 && <li className="stack tight"><h3>Key idea</h3><Md text={sol.concept} /></li>}
              {steps.map((s, i) => (
                <li key={i} className="stack tight">
                  <div className="row between">
                    <h3>Step {i + 1}: {s.title}</h3>
                    {s.check && !s.check.ok && <span className="badge bad"><Icon name="cross" /> check failed</span>}
                  </div>
                  <Md text={s.explain} />
                  {s.compute && s.result && <p className="small muted">Calculator: <code>{s.compute}</code></p>}
                  {s.result && <p><strong>= <Md text={s.result} inline /></strong></p>}
                  {s.check && !s.check.ok && <p className="small notice bad">{s.check.reason}</p>}
                </li>
              ))}
              {allShown && <li className="stack tight"><h3>Answer</h3><Md className="ask" text={sol.answer} /></li>}
            </ol>
            <form className="row" style={{ marginTop: 16 }} onSubmit={(e) => { e.preventDefault(); void checkAnswer(); }}>
              <input className="grow" value={answer} onChange={(e) => setAnswer(e.target.value)} placeholder="Your final answer, with its unit" aria-label="Your final answer" maxLength={500} />
              <button disabled={!answer.trim() || !!busy}>Check my answer</button>
              {!allShown && <button type="button" onClick={() => keep({ shown: shown + 1 })}>{shown === 0 ? "Hint: the key idea" : shown === sol.steps.length ? "Show the last step and answer" : `Show step ${shown}`}</button>}
            </form>
            {verdict && (
              <p className={`notice ${verdict.ok ? "" : verdict.unsure ? "warn" : "bad"}`} aria-live="polite" style={{ marginTop: 12 }}>
                {verdict.ok ? `Correct. ${verdict.reason ?? ""}` : verdict.unsure ? verdict.reason : `Not yet. ${verdict.reason ?? ""} Try again, or have your working checked above.`}
              </p>
            )}
          </section>
        )}
        {(beside ? later : chat.turns).map(turn)}
      </div>
      <div className="dock"><Composer hint="Ask about this problem" onSend={(t) => ask(t)} busy={chat.busy} onStop={chat.stop} stt={engine.stt} draft={chat.draft} /></div>
    </main>
  );
}

function Givens({ sol, fresh }: { sol: Solution; fresh: boolean }) {
  return (
    <div className="stack tight">
      <p>{sol.verified ? <span className="badge ok"><Icon name="check" /> numbers from the calculator</span> : <span className="badge warn">{sol.reasoned ? "worked out in words: no calculator checked this" : sol.answerCheck ? "not confirmed: check the steps" : "answer not checked: compare with your notes"}</span>}</p>
      {sol.missing && <p className="notice warn small">This working needs something the problem does not give: {sol.missing.join(", ")}. Without it there is no number to find, so the answer keeps the letter.</p>}
      {sol.assumed && <p className="notice warn small">Not in the problem, so this was assumed: {sol.assumed.join("; ")}. Check that it fits your question.</p>}
      {sol.givens.length > 0 && (
        <table className="table">
          <tbody>{sol.givens.map((g, i) => <tr key={i}><td><Md text={`$${g.symbol}$`} inline /></td><td>{g.value}</td><td className="muted">{g.meaning}</td></tr>)}</tbody>
        </table>
      )}
      <p><strong>Find</strong> <Md text={sol.find} inline /></p>
      {fresh && <p className="muted">Try it yourself first. Take help only when you need it.</p>}
    </div>
  );
}
