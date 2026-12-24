"use client";

import { useRef, useState } from "react";
import { Cite } from "@/components/Cite";
import { useGenerate } from "@/components/Generate";
import { Md } from "@/components/Md";
import { NeedSources, PageHead } from "@/components/PageHead";
import { postJson } from "@/lib/client";
import { WEBSITE } from "@/lib/edition";
import { readLocal, useLocal } from "@/lib/useLocal";
import type { Grade, TestQuestion } from "@/lib/generate";

function QuestionCard({ setId, q, n }: { setId: string; q: TestQuestion; n: number }) {
  // Kept on this device, so a reload loses nothing.
  const [answer, setAnswer] = useLocal(`openchalk:test:${q.id}`, "");
  const [grade, setGrade] = useLocal<Grade | null>(`openchalk:test:${q.id}:grade`, null);
  const [appeal, setAppeal] = useState("");
  const [appealing, setAppealing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const ctrl = useRef<AbortController | null>(null);

  async function submit(withAppeal?: string) {
    setBusy(true);
    setError("");
    ctrl.current = new AbortController();
    try {
      const g = await postJson<Grade>(`/api/sets/${setId}/grade`, { questionId: q.id, answer, appeal: withAppeal }, "POST", ctrl.current.signal);
      setGrade(g);
      setAppealing(false);
    } catch (e) {
      if (!ctrl.current.signal.aborted) setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="question stack">
      <div className="row between top">
        <h3>Question {n}</h3>
        <span className="marks">{q.marks} marks</span>
      </div>
      <Md text={q.question} />
      <textarea value={answer} onChange={(e) => setAnswer(e.target.value)} aria-label={`Answer to question ${n}`} placeholder="Write your answer as you would in the exam. LaTeX like $V = IR$ is fine." rows={7} disabled={busy} />
      <div className="row between">
        <Cite c={q.citation} />
        <button className="primary" onClick={() => submit()} disabled={busy || !answer.trim()}>{busy && <span className="spinner" />} {grade ? "Mark it again" : "Mark my answer"}</button>
      </div>
      {busy && (
        <div className="notice small row">
          <span className="grow" aria-live="polite">{WEBSITE ? "Marking against the scheme…" : "Marking against the scheme. A local model takes a minute or more for this."}</span>
          <button className="ghost small" onClick={() => ctrl.current?.abort()}>Stop</button>
        </div>
      )}
      {error && <p className="notice bad small" role="alert">{error}</p>}
      {grade && (
        <div className="stack">
          <div className="row">
            <span className="score red">{grade.score}/{grade.outOf}</span>
            <div className="grow"><Md text={grade.feedback} /></div>
          </div>
          <table className="table small">
            <tbody>
              {grade.awarded.map((a, i) => (
                <tr key={i}>
                  <td><Md text={a.point} inline /></td>
                  <td className="nums" style={{ width: 50 }}><strong>{a.marks}</strong></td>
                  <td className="muted">{a.comment}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {grade.missing.length > 0 && (
            <div className="notice warn small">
              <strong>Marks you missed</strong>
              <ul>{grade.missing.map((m, i) => <li key={i}><Md text={m} inline /></li>)}</ul>
            </div>
          )}
          {!appealing ? (
            <button className="ghost" onClick={() => setAppealing(true)}>Disagree? Appeal this mark</button>
          ) : (
            <div className="stack tight">
              <textarea value={appeal} onChange={(e) => setAppeal(e.target.value)} aria-label="Your appeal" placeholder="Say why your answer deserves more marks, e.g. I used superposition, which is equivalent." />
              <button onClick={() => submit(appeal)} disabled={busy || !appeal.trim()}>Send appeal</button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

export function TestView({ setId, initial, hasSources }: { setId: string; initial: TestQuestion[]; hasSources: boolean }) {
  const [questions, setQuestions] = useState(initial);
  const gen = useGenerate<TestQuestion[]>(setId, "test");

  async function newPaper() {
    const written = questions.some((q) => readLocal(`openchalk:test:${q.id}`, "").trim());
    if (written && !confirm("Set a new paper? This one and your answers to it will be replaced.")) return;
    const t = await gen.run({ kind: "test", count: 4 });
    if (!t) return;
    for (const q of questions) for (const k of ["", ":grade"]) localStorage.removeItem(`openchalk:test:${q.id}${k}`);
    setQuestions(t);
  }

  return (
    <>
      <PageHead title="Written test" sub="Semester-style questions, marked against a scheme. Paraphrases and other valid methods get credit.">
        <button className={questions.length ? "" : "primary"} disabled={gen.busy || !hasSources} onClick={newPaper}>
          {questions.length ? "New paper" : "Set me a paper"}
        </button>
      </PageHead>
      <div className="stack">
        {gen.status}
        {!hasSources && <NeedSources setId={setId} what="Papers are set" />}
        {questions.length > 0 && (
          <article className="paper">
            {questions.map((q, i) => <QuestionCard key={q.id} setId={setId} q={q} n={i + 1} />)}
          </article>
        )}
      </div>
    </>
  );
}
