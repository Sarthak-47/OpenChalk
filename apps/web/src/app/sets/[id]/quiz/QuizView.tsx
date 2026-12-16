"use client";

import { useState } from "react";
import { Cite } from "@/components/Cite";
import { useGenerate } from "@/components/Generate";
import { Md } from "@/components/Md";
import { postJson } from "@/lib/client";
import type { QuizQuestion } from "@/lib/generate";

const CONFIDENCE = ["Guessing", "Unsure", "50/50", "Fairly sure", "Certain"];

function normalize(s: string) {
  return s.toLowerCase().replace(/[^\p{L}\p{N}.]+/gu, "");
}

export function QuizView({ setId, initial, hasSources }: { setId: string; initial: QuizQuestion[]; hasSources: boolean }) {
  const [questions, setQuestions] = useState(initial);
  const [i, setI] = useState(0);
  const [confidence, setConfidence] = useState<number | null>(null);
  const [picked, setPicked] = useState<number | null>(null);
  const [typed, setTyped] = useState("");
  const [checked, setChecked] = useState<boolean | null>(null);
  const [score, setScore] = useState({ right: 0, total: 0, cards: 0 });
  const gen = useGenerate<QuizQuestion[]>(setId);

  const q = questions[i];

  function reset() {
    setConfidence(null);
    setPicked(null);
    setTyped("");
    setChecked(null);
  }

  async function submit(correct: boolean) {
    setChecked(correct);
    const mistake = q.type === "mcq"
      ? { front: q.question, back: `${q.options[q.answer]}\n\n${q.explanations[q.answer] ?? ""}` }
      : { front: q.sentence, back: q.answer };
    const r = await postJson<{ cardAdded: number }>(`/api/sets/${setId}/attempts`, {
      activity: q.type === "mcq" ? "quiz" : "blank",
      question: q.type === "mcq" ? q.question : q.sentence,
      correct,
      confidence: confidence === null ? null : confidence + 1,
      mistake,
    }).catch(() => ({ cardAdded: 0 }));
    setScore((s) => ({ right: s.right + (correct ? 1 : 0), total: s.total + 1, cards: s.cards + r.cardAdded }));
  }

  async function newQuiz() {
    const qs = await gen.run({ kind: "quiz", count: 8 });
    if (qs) {
      setQuestions(qs);
      setI(0);
      setScore({ right: 0, total: 0, cards: 0 });
      reset();
    }
  }

  return (
    <div className="stack" style={{ maxWidth: 760 }}>
      <div className="row">
        <button className="primary" disabled={gen.busy || !hasSources} onClick={newQuiz}>{questions.length ? "New quiz" : "Make a quiz"}</button>
        {questions.length > 0 && <span className="muted small">Question {Math.min(i + 1, questions.length)} of {questions.length} · Score {score.right}/{score.total}</span>}
      </div>
      {gen.status}
      {!hasSources && <div className="empty">Add material on the Sources tab first.</div>}

      {q && (
        <div className="card stack">
          <div className="row small"><span className="badge">{q.type === "mcq" ? "Multiple choice" : "Fill in the blank"}</span><Cite c={q.citation} /></div>
          <Md text={q.type === "mcq" ? q.question : q.sentence} />

          {confidence === null ? (
            <div className="stack">
              <p className="small muted">Before you answer: how sure are you that you know this?</p>
              <div className="row">
                {CONFIDENCE.map((label, n) => <button key={n} onClick={() => setConfidence(n)}>{label}</button>)}
              </div>
            </div>
          ) : q.type === "mcq" ? (
            <div className="stack">
              {q.options.map((o, n) => {
                const cls = checked === null ? "" : n === q.answer ? "correct" : n === picked ? "wrong" : "";
                return (
                  <button key={n} className={`choice ${cls}`} disabled={checked !== null} onClick={() => { setPicked(n); submit(n === q.answer); }}>
                    <strong>{String.fromCharCode(65 + n)}.</strong>&nbsp;<Md text={o} inline />
                  </button>
                );
              })}
              {checked !== null && picked !== null && (
                <div className={`notice ${checked ? "" : "bad"}`}>
                  <strong>{checked ? "Correct." : "Not quite."}</strong>
                  <Md text={q.explanations[picked] ?? ""} />
                  {!checked && <Md text={`**Right answer:** ${q.explanations[q.answer] ?? q.options[q.answer]}`} />}
                </div>
              )}
            </div>
          ) : (
            <form className="stack" onSubmit={(e) => { e.preventDefault(); if (checked === null && typed.trim()) submit([q.answer, ...q.accept].some((a) => normalize(a) === normalize(typed))); }}>
              <input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Your answer" disabled={checked !== null} autoFocus />
              {checked === null ? <button className="primary" disabled={!typed.trim()}>Check</button> : (
                <div className={`notice ${checked ? "" : "bad"}`}>{checked ? "Correct." : <>Answer: <Md text={q.answer} inline /></>}</div>
              )}
            </form>
          )}

          {checked !== null && (
            <div className="row">
              {checked === false && <span className="small muted">Added to your flashcards for review.</span>}
              <span className="spacer" />
              <button className="primary" onClick={() => { setI(i + 1); reset(); }}>{i + 1 < questions.length ? "Next question" : "Finish"}</button>
            </div>
          )}
        </div>
      )}

      {questions.length > 0 && i >= questions.length && (
        <div className="card stack">
          <h2>{score.right} / {score.total}</h2>
          <p className="muted">{score.cards > 0 ? `${score.cards} missed question${score.cards === 1 ? "" : "s"} became flashcards.` : "Nothing missed. Nice."} See how well your confidence matched your answers on the Progress tab.</p>
          <div className="row"><button onClick={() => { setI(0); reset(); setScore({ right: 0, total: 0, cards: 0 }); }}>Retry this quiz</button><button className="primary" onClick={newQuiz}>New quiz</button></div>
        </div>
      )}
    </div>
  );
}
