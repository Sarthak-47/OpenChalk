"use client";

import { useState } from "react";
import { Md } from "@/components/Md";
import { PhotoInput } from "@/components/PhotoInput";
import { postJson } from "@/lib/client";
import type { Solution, WorkCheck } from "@/lib/solve";

/**
 * Learn the method, not just the answer: the solution is computed and
 * checked first, then revealed one rung at a time while the student works.
 */
export function SolveView({ setId }: { setId: string }) {
  const [problem, setProblem] = useState("");
  const [photo, setPhoto] = useState<string | null>(null);
  const [sol, setSol] = useState<Solution | null>(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  // 0 = givens only, 1 = + key idea, 2.. = steps revealed
  const [shown, setShown] = useState(0);
  const [answer, setAnswer] = useState("");
  const [verdict, setVerdict] = useState<{ ok: boolean; reason?: string } | null>(null);
  const [working, setWorking] = useState("");
  const [workPhoto, setWorkPhoto] = useState<string | null>(null);
  const [check, setCheck] = useState<(WorkCheck & { working: string }) | null>(null);

  async function solve() {
    setBusy("Solving and checking every number…");
    setError("");
    setSol(null);
    setVerdict(null);
    setCheck(null);
    setShown(0);
    try {
      const r = await postJson<{ solution: Solution; problem: string }>(`/api/sets/${setId}/solve`, { action: "solve", problem, image: photo ?? undefined });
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
      const v = await postJson<{ ok: boolean; reason?: string }>(`/api/sets/${setId}/solve`, { action: "answer", solution: sol, answer });
      setVerdict(v);
      await postJson(`/api/sets/${setId}/attempts`, {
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
    <div className="stack" style={{ maxWidth: 860 }}>
      <div className="card stack">
        <label htmlFor="problem">Problem</label>
        <textarea id="problem" value={problem} onChange={(e) => setProblem(e.target.value)} placeholder="e.g. A 12 V battery drives 2 kΩ and 4 kΩ in series. Find the current and the power in the 4 kΩ resistor." />
        <div className="row">
          <PhotoInput onChange={setPhoto} label="Photo of the problem" />
          <span className="spacer" />
          <button className="primary" onClick={solve} disabled={!!busy || (!problem.trim() && !photo)}>Start</button>
        </div>
      </div>
      {busy && <p className="notice small"><span className="spinner" /> {busy}</p>}
      {error && <p className="notice bad small">{error}</p>}

      {sol && (
        <>
          <div className="card stack">
            <div className="row between">
              <h3 style={{ margin: 0 }}>Givens</h3>
              {sol.verified ? <span className="badge">✓ every number re-computed and checked</span> : <span className="badge warn">Some steps could not be checked by calculator</span>}
            </div>
            <table className="given-table">
              <tbody>
                {sol.givens.map((g, i) => (
                  <tr key={i}>
                    <td style={{ width: 90 }}><Md text={`$${g.symbol}$`} inline /></td>
                    <td>{g.value}</td>
                    <td className="muted">{g.meaning}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p><strong>Find:</strong> <Md text={sol.find} inline /></p>
            <p className="small muted">Try it yourself first. Reveal help only when you need it.</p>
          </div>

          {shown >= 1 && (
            <div className="card"><strong>Key idea: </strong><Md text={sol.concept} inline /></div>
          )}
          {steps.map((s, i) => (
            <div key={i} className={`step card ${s.check ? (s.check.ok ? "ok" : "bad") : ""}`}>
              <div className="row between"><strong>Step {i + 1}: {s.title}</strong>{s.check && <span className={`badge ${s.check.ok ? "" : "bad"}`}>{s.check.ok ? "✓ checked" : "✗ check failed"}</span>}</div>
              <Md text={s.explain} />
              {s.result && <p><strong>= {s.result}</strong></p>}
              {s.check && !s.check.ok && <p className="small notice bad">{s.check.reason}</p>}
            </div>
          ))}
          {allShown && (
            <div className="card"><strong>Answer: </strong><Md text={sol.answer} inline /></div>
          )}

          <div className="row">
            {!allShown && (
              <button onClick={() => setShown((n) => n + 1)}>
                {shown === 0 ? "Hint: key idea" : shown === sol.steps.length ? "Show the answer" : `Show step ${shown}`}
              </button>
            )}
            <form className="row" style={{ flex: 1 }} onSubmit={(e) => { e.preventDefault(); submitAnswer(); }}>
              <input value={answer} onChange={(e) => setAnswer(e.target.value)} placeholder="Your final answer, with units (e.g. 2 mA)" style={{ flex: 1 }} />
              <button className="primary" disabled={!answer.trim() || !!busy}>Check answer</button>
            </form>
          </div>
          {verdict && (
            <p className={`notice ${verdict.ok ? "" : "bad"}`}>
              {verdict.ok ? "Correct, with the right units." : `Not yet. ${verdict.reason ?? ""} Try again, or check your working below.`}
            </p>
          )}

          <div className="card stack">
            <h3>Find my mistake</h3>
            <p className="small muted">Paste or photograph your working. OpenChalk finds the first line that goes wrong, without giving away the fix.</p>
            <textarea value={working} onChange={(e) => setWorking(e.target.value)} placeholder={"One line per step, e.g.\nR = 2k + 4k = 6k\nI = 12 / 6k = 0.5 mA"} />
            <div className="row">
              <PhotoInput onChange={setWorkPhoto} label="Photo of my working" />
              <span className="spacer" />
              <button onClick={checkMyWorking} disabled={!!busy || (!working.trim() && !workPhoto)}>Check my working</button>
            </div>
            {check && (
              <div className="stack">
                {check.lines.map((l, i) => (
                  <div key={i} className={`step ${l.ok ? "ok" : "bad"}`}>
                    <Md text={l.line} />
                    {!l.ok && <p className="small" style={{ color: "var(--bad)" }}>{l.issue}</p>}
                  </div>
                ))}
                {check.firstError >= 0 ? <p className="notice warn small"><strong>Hint:</strong> {check.hint}</p> : <p className="notice small">Every line checks out.</p>}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
