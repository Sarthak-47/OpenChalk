"use client";

import { useState } from "react";
import { Icon } from "@/components/Icon";
import { Md } from "@/components/Md";
import { PageHead } from "@/components/PageHead";
import { PhotoInput } from "@/components/PhotoInput";
import { postJson, readNdjson } from "@/lib/client";
import type { AnswerVerdict, Solution, WorkCheck } from "@/lib/solve";

/**
 * Learn the method, not just the answer: the solution is computed and
 * checked first, then revealed one rung at a time while the student works.
 */
export function SolveView({ setId, topic }: { setId: string; /** From the study plan. */ topic?: string }) {
  const [problem, setProblem] = useState("");
  const [photo, setPhoto] = useState<string | null>(null);
  const [sol, setSol] = useState<Solution | null>(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  // 0 = givens only, 1 = + key idea, 2.. = steps revealed
  const [shown, setShown] = useState(0);
  const [answer, setAnswer] = useState("");
  const [verdict, setVerdict] = useState<AnswerVerdict | null>(null);
  const [working, setWorking] = useState("");
  const [workPhoto, setWorkPhoto] = useState<string | null>(null);
  const [check, setCheck] = useState<(WorkCheck & { working: string }) | null>(null);

  async function newProblem() {
    if (!topic) return;
    setBusy("Writing a problem…");
    setError("");
    try {
      setProblem((await postJson<{ problem: string }>(`/api/sets/${setId}/solve`, { action: "problem", topic })).problem);
      setSol(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy("");
    }
  }

  async function solve() {
    setBusy("Setting it up…");
    setError("");
    setSol(null);
    setVerdict(null);
    setCheck(null);
    setShown(0);
    try {
      const res = await fetch(`/api/sets/${setId}/solve`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "solve", problem, image: photo ?? undefined, progress: true }) });
      const r = await readNdjson<{ solution: Solution; problem: string }>(res, (o) => setBusy(String(o.message ?? "")));
      setSol(r.solution);
      if (!problem.trim()) setProblem(r.problem);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy("");
    }
  }

  async function submitAnswer() {
    if (!sol || !answer.trim()) return;
    setBusy("Checking…");
    try {
      const v = await postJson<AnswerVerdict>(`/api/sets/${setId}/solve`, { action: "answer", solution: sol, answer });
      setVerdict(v);
      // What could not be checked says nothing about the student.
      if (!v.unsure) await postJson(`/api/sets/${setId}/attempts`, {
        activity: "solve",
        question: sol.problem,
        correct: v.ok,
        mistake: v.ok ? undefined : { front: sol.problem, back: `${sol.concept}\n\nAnswer: ${sol.answer}`, tag: "numerical" },
      }).catch(() => {});
      if (v.ok) setShown(sol.steps.length + 2);
    } finally {
      setBusy("");
    }
  }

  async function checkMyWorking() {
    if (!sol) return;
    setBusy("Reading your working…");
    setError("");
    try {
      const r = await postJson<{ check: WorkCheck; working: string }>(`/api/sets/${setId}/solve`, { action: "working", solution: sol, working, image: workPhoto ?? undefined });
      setCheck({ ...r.check, working: r.working });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy("");
    }
  }

  const steps = sol ? sol.steps.slice(0, Math.max(0, shown - 1)) : [];
  const allShown = sol ? shown >= sol.steps.length + 1 : false;

  return (
    <>
      <PageHead title="Solve" sub="Learn the method, not just the answer. Numbers come from a calculator, not from the AI, and are worked out a second way before they get a tick. A tick is good evidence, not proof. Steps are revealed one at a time." />
      <div className="read stack">
        {topic && <button disabled={!!busy} onClick={newProblem} style={{ alignSelf: "flex-start" }}>Give me a problem on {topic}</button>}
        <div>
          <label htmlFor="problem">Your problem</label>
          <textarea id="problem" value={problem} onChange={(e) => setProblem(e.target.value)} placeholder="e.g. A 12 V battery drives 2 kΩ and 4 kΩ in series. Find the current and the power in the 4 kΩ resistor." />
        </div>
        <div className="row between">
          <PhotoInput onChange={setPhoto} label="Photo of the problem" />
          <button className={sol ? "" : "primary"} onClick={solve} disabled={!!busy || (!problem.trim() && !photo)}>{sol ? "Start again" : "Set it up"}</button>
        </div>
        {busy && <p className="notice small" aria-live="polite"><span className="spinner" /> {busy}</p>}
        {error && <p className="notice bad small" role="alert">{error}</p>}
      </div>

      {sol && (
        <div className="read">
          <section className="section">
            <div className="row between">
              <h2 style={{ margin: 0 }}>{sol.givens.length ? "What you are given" : "The problem"}</h2>
              {sol.verified ? <span className="badge ok"><Icon name="check" /> numbers from the calculator</span> : <span className="badge warn">{sol.reasoned ? "worked out in words: no calculator checked this" : sol.answerCheck ? "not confirmed: check the steps" : "answer not checked: compare with your notes"}</span>}
            </div>
            {sol.missing && <p className="notice warn">This working needs something the problem does not give: {sol.missing.join(", ")}. Without it there is no number to find, so the answer keeps the letter. Add the value to the problem and solve it again.</p>}
            {sol.assumed && <p className="notice warn">Not in the problem, so this was assumed: {sol.assumed.join("; ")}. Check that it fits your question.</p>}
            {sol.givens.length > 0 && <table className="table" style={{ margin: "10px 0 14px" }}>
              <tbody>
                {sol.givens.map((g, i) => (
                  <tr key={i}>
                    <td style={{ width: 90 }}><Md text={`$${g.symbol}$`} inline /></td>
                    <td>{g.value}</td>
                    <td className="muted">{g.meaning}</td>
                  </tr>
                ))}
              </tbody>
            </table>}
            <p><strong>Find</strong> <Md text={sol.find} inline /></p>
            {shown === 0 && !verdict && <p className="muted">Try it yourself first. Reveal help only when you need it.</p>}
          </section>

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

          <div className="card stack">
            <form className="row" onSubmit={(e) => { e.preventDefault(); submitAnswer(); }}>
              <input className="grow" value={answer} onChange={(e) => setAnswer(e.target.value)} placeholder="Your final answer with units, e.g. 2 mA" aria-label="Your final answer" />
              <button className="primary" disabled={!answer.trim() || !!busy}>Check my answer</button>
              {!allShown && (
                <button type="button" onClick={() => setShown((n) => n + 1)}>
                  {shown === 0 ? "Hint: the key idea" : shown === sol.steps.length ? "Show the last step and answer" : `Show step ${shown}`}
                </button>
              )}
            </form>
            {verdict && (
              <p className={`notice ${verdict.ok ? "" : verdict.unsure ? "warn" : "bad"}`} aria-live="polite">
                {verdict.ok ? `Correct. ${verdict.reason ?? ""}` : verdict.unsure ? verdict.reason : `Not yet. ${verdict.reason ?? ""} Try again, or check your working below.`}
              </p>
            )}
          </div>

          <section className="section stack">
            <div>
              <h2>Find my mistake</h2>
              <p className="muted">Type or photograph your working. OpenChalk points at the first line that goes wrong, without giving away the fix.</p>
            </div>
            <textarea value={working} onChange={(e) => setWorking(e.target.value)} aria-label="Your working" placeholder={"One line per step, e.g.\nR = 2k + 4k = 6k\nI = 12 / 6k = 0.5 mA"} />
            <div className="row between">
              <PhotoInput onChange={setWorkPhoto} label="Photo of my working" />
              <button onClick={checkMyWorking} disabled={!!busy || (!working.trim() && !workPhoto)}>Check my working</button>
            </div>
            {check && (
              <>
                <ol className="worked">
                  {check.lines.map((l, i) => (
                    <li key={i} className={l.ok ? "" : "bad"}>
                      <Icon name={l.ok ? "check" : "cross"} />
                      <div>
                        <Md text={l.line} />
                        {!l.ok && <p className="small bad-text">{l.issue}</p>}
                      </div>
                    </li>
                  ))}
                </ol>
                {check.firstError >= 0 ? <p className="notice warn"><strong>Hint:</strong> {check.hint}</p> : <p className="notice">Every line checks out.</p>}
              </>
            )}
          </section>
        </div>
      )}
    </>
  );
}
