"use client";

import { useState } from "react";
import { Cite } from "@/components/Cite";
import { useGenerate } from "@/components/Generate";
import { Md } from "@/components/Md";
import { postJson } from "@/lib/client";
import type { Grade, TestQuestion } from "@/lib/generate";

function QuestionCard({ setId, q, n }: { setId: string; q: TestQuestion; n: number }) {
  const [answer, setAnswer] = useState("");
  const [grade, setGrade] = useState<Grade | null>(null);
  const [appeal, setAppeal] = useState("");
  const [appealing, setAppealing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(withAppeal?: string) {
    setBusy(true);
    setError("");
    try {
      const g = await postJson<Grade>(`/api/sets/${setId}/grade`, { questionId: q.id, answer, appeal: withAppeal });
      setGrade(g);
      setAppealing(false);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card stack">
      <div className="row between">
        <strong>Q{n}. ({q.marks} marks)</strong>
        <Cite c={q.citation} />
      </div>
      <Md text={q.question} />
      <textarea value={answer} onChange={(e) => setAnswer(e.target.value)} placeholder="Write your answer as you would in the exam. LaTeX like $V = IR$ is fine." rows={6} disabled={busy} />
      <div className="row">
        <button className="primary" onClick={() => submit()} disabled={busy || !answer.trim()}>{busy && <span className="spinner" />} {grade ? "Re-grade" : "Submit for grading"}</button>
      </div>
      {error && <p className="notice bad small">{error}</p>}
      {grade && (
        <div className="stack">
          <div className="row">
            <span style={{ fontSize: "1.6rem", fontWeight: 700 }}>{grade.score}/{grade.outOf}</span>
            <span className="muted">{grade.feedback}</span>
          </div>
          <table className="given-table small">
            <tbody>
              {grade.awarded.map((a, i) => (
                <tr key={i}>
                  <td><Md text={a.point} inline /></td>
                  <td style={{ width: 60 }}><strong>{a.marks}</strong></td>
                  <td className="muted">{a.comment}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {grade.missing.length > 0 && (
            <div className="notice warn small">
              <strong>Missing:</strong>
              <ul>{grade.missing.map((m, i) => <li key={i}><Md text={m} inline /></li>)}</ul>
            </div>
          )}
          {!appealing ? (
            <button className="ghost" onClick={() => setAppealing(true)}>Disagree? Appeal this grade</button>
          ) : (
            <div className="stack">
              <textarea value={appeal} onChange={(e) => setAppeal(e.target.value)} placeholder="Explain why your answer deserves more marks (e.g. 'I used the superposition method, which is equivalent')." />
              <button onClick={() => submit(appeal)} disabled={busy || !appeal.trim()}>Send appeal</button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function TestView({ setId, initial, hasSources }: { setId: string; initial: TestQuestion[]; hasSources: boolean }) {
  const [questions, setQuestions] = useState(initial);
  const gen = useGenerate<TestQuestion[]>(setId);
  return (
    <div className="stack" style={{ maxWidth: 860 }}>
      <div className="row">
        <button className="primary" disabled={gen.busy || !hasSources} onClick={async () => { const t = await gen.run({ kind: "test", count: 4 }); if (t) setQuestions(t); }}>
          {questions.length ? "New test paper" : "Set me a test"}
        </button>
        <span className="muted small">Semester-style written questions, graded against a marking scheme. Paraphrases and other valid methods get credit.</span>
      </div>
      {gen.status}
      {!hasSources && <div className="empty">Add material on the Sources tab first.</div>}
      {questions.map((q, i) => <QuestionCard key={q.id} setId={setId} q={q} n={i + 1} />)}
    </div>
  );
}
