"use client";

import Link from "next/link";
import { useState } from "react";
import { Cite } from "@/components/Cite";
import { useGenerate } from "@/components/Generate";
import { Icon } from "@/components/Icon";
import { Md } from "@/components/Md";
import { NeedSources, PageHead } from "@/components/PageHead";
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

  const over = questions.length > 0 && i >= questions.length;

  return (
    <>
      <PageHead title="Quiz" sub={q ? `Question ${i + 1} of ${questions.length}. ${score.right} right so far.` : "Eight questions from your material. Misses become flashcards."}>
        <button className={questions.length ? "" : "primary"} disabled={gen.busy || !hasSources} onClick={newQuiz}>{questions.length ? "New quiz" : "Make a quiz"}</button>
      </PageHead>
      <div className="stack read">
        {gen.status}
        {!hasSources && <NeedSources setId={setId} what="Quizzes are written" />}

        {q && (
          <>
            <Md className="ask" text={q.type === "mcq" ? q.question : q.sentence} />
            {confidence === null ? (
              <div className="stack">
                <p className="muted">Before you see the {q.type === "mcq" ? "options" : "answer box"}: how sure are you that you know this?</p>
                <div className="row">
                  {CONFIDENCE.map((label, n) => <button key={n} onClick={() => setConfidence(n)}>{label}</button>)}
                </div>
              </div>
            ) : q.type === "mcq" ? (
              <div className="stack tight">
                {q.options.map((o, n) => {
                  const cls = checked === null ? "" : n === q.answer ? "correct" : n === picked ? "wrong" : "";
                  return (
                    <button key={n} className={`choice ${cls}`} disabled={checked !== null} onClick={() => { setPicked(n); submit(n === q.answer); }}>
                      <span className="letter">{String.fromCharCode(65 + n)}</span> <Md text={o} inline />
                      {cls && <Icon name={cls === "correct" ? "check" : "cross"} />}
                    </button>
                  );
                })}
              </div>
            ) : (
              <form className="row" onSubmit={(e) => { e.preventDefault(); if (checked === null && typed.trim()) submit([q.answer, ...q.accept].some((a) => normalize(a) === normalize(typed))); }}>
                <input className="grow" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Your answer" aria-label="Your answer" disabled={checked !== null} autoFocus />
                {checked === null && <button className="primary" disabled={!typed.trim()}>Check</button>}
              </form>
            )}

            {checked !== null && (
              <>
                <div className={`notice stack tight ${checked ? "" : "bad"}`} aria-live="polite">
                  <strong>{checked ? "Correct." : "Not quite. It is in your flashcards now, so it will come back."}</strong>
                  {q.type === "mcq" && picked !== null ? (
                    <>
                      <Md text={q.explanations[picked] ?? ""} />
                      {!checked && <Md text={`**Right answer:** ${q.explanations[q.answer] ?? q.options[q.answer]}`} />}
                    </>
                  ) : q.type !== "mcq" && !checked ? <p>Answer: <Md text={q.answer} inline /></p> : null}
                </div>
                <div className="row between">
                  <Cite c={q.citation} />
                  <button className="primary" autoFocus onClick={() => { setI(i + 1); reset(); }}>{i + 1 < questions.length ? "Next question" : "See your score"}</button>
                </div>
              </>
            )}
          </>
        )}

        {over && (
          <div className="stack">
            <p className="score">{score.right} of {score.total}</p>
            <p>
              {score.cards > 0 ? `${score.cards} missed question${score.cards === 1 ? "" : "s"} became flashcards. ` : score.right === score.total ? "Nothing missed. Nice. " : ""}
              <Link href={`/sets/${setId}/progress`}>See how well your confidence matched your answers</Link>.
            </p>
            <div className="row">
              <button className="primary" onClick={newQuiz} disabled={gen.busy}>New quiz</button>
              <button onClick={() => { setI(0); reset(); setScore({ right: 0, total: 0, cards: 0 }); }}>Retry this one</button>
            </div>
          </div>
        )}
      </div>
    </>
  );
}
