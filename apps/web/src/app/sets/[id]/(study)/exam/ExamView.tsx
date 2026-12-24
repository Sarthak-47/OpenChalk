"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Cite } from "@/components/Cite";
import { useGenerate } from "@/components/Generate";
import { Md } from "@/components/Md";
import { PageHead } from "@/components/PageHead";
import { TaskList } from "@/components/TaskList";
import { postJson } from "@/lib/client";
import { mockQuestionCount, type ExamInfo, type PlanDay } from "@/lib/exam";
import type { Grade, MockPaper } from "@/lib/generate";
import type { Triage } from "@/lib/triage";
import { useLocal } from "@/lib/useLocal";
import { ShortOfTime } from "./ShortOfTime";

/* ---------- exam date form ---------- */

function ExamForm({ setId, info, onDone }: { setId: string; info: ExamInfo | null; onDone: () => void }) {
  const [date, setDate] = useState(info?.date ?? "");
  const [perDay, setPerDay] = useState(info?.minutesPerDay ?? 90);
  const [mock, setMock] = useState(info?.mockMinutes ?? 60);
  const [error, setError] = useState("");
  return (
    <form
      className="card row"
      onSubmit={async (e) => {
        e.preventDefault();
        try {
          await postJson(`/api/sets/${setId}/exam`, { date, minutesPerDay: perDay, mockMinutes: mock }, "PUT");
          onDone();
        } catch (err) {
          setError((err as Error).message);
        }
      }}
    >
      <div>
        <label htmlFor="exam-date">Exam date</label>
        <input id="exam-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
      </div>
      <div>
        <label htmlFor="per-day">Time each day</label>
        <select id="per-day" value={perDay} onChange={(e) => setPerDay(Number(e.target.value))}>
          {[30, 45, 60, 90, 120, 180, 240].map((m) => <option key={m} value={m}>{m < 60 ? `${m} min` : `${m / 60} h`}</option>)}
        </select>
      </div>
      <div>
        <label htmlFor="mock-len">Paper length</label>
        <select id="mock-len" value={mock} onChange={(e) => setMock(Number(e.target.value))}>
          {[30, 60, 90, 120, 180].map((m) => <option key={m} value={m}>{m < 60 ? `${m} min` : `${m / 60} h`}</option>)}
        </select>
      </div>
      <button className="primary" disabled={!date} style={{ alignSelf: "flex-end" }}>{info ? "Update plan" : "Make my plan"}</button>
      {error && <p className="notice bad small" role="alert" style={{ width: "100%" }}>{error}</p>}
    </form>
  );
}

/* ---------- mock exam ---------- */

type Result = { grades: (Grade | null)[]; handedInAt: number };

function MockExam({ setId, mock: initial, minutes, hasSources }: { setId: string; mock: MockPaper | null; minutes: number; hasSources: boolean }) {
  const [mock, setMock] = useState(initial);
  const gen = useGenerate<MockPaper>(setId, "mock");
  const key = mock ? `openchalk:mock:${setId}:${mock.generatedAt}` : "openchalk:mock:none";
  const [startedAt, setStartedAt] = useLocal<number | null>(`${key}:start`, null);
  const [answers, setAnswers] = useLocal<Record<string, string>>(`${key}:answers`, {});
  const [result, setResult] = useLocal<Result | null>(`${key}:result`, null);
  const [grading, setGrading] = useState("");
  const [now, setNow] = useState(() => Date.now());
  const running = Boolean(mock && startedAt && !result && !grading);
  const deadline = mock && startedAt ? startedAt + mock.minutes * 60_000 : 0;
  const left = Math.max(0, deadline - now);

  // The clock ticks every second and hands the paper in when time is up
  // (also right after a reload past the deadline).
  const handInRef = useRef<() => void>(() => {});
  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => {
      const n = Date.now();
      setNow(n);
      if (n >= deadline) {
        clearInterval(t);
        handInRef.current();
      }
    }, 1000);
    return () => clearInterval(t);
  }, [running, deadline]);

  /** Mark the paper. After a failure only what was left unmarked is tried again. */
  async function handIn(earlier?: Result) {
    if (!mock || grading) return;
    const grades: (Grade | null)[] = [];
    for (let i = 0; i < mock.questions.length; i++) {
      const q = mock.questions[i];
      const known = earlier?.grades[i];
      if (known) {
        grades.push(known);
        continue;
      }
      const a = (answers[q.id] ?? "").trim();
      setGrading(`Marking question ${i + 1} of ${mock.questions.length}…`);
      if (!a) {
        grades.push({ score: 0, outOf: q.marks, awarded: [], missing: q.scheme.map((s) => s.point), feedback: "Not answered." });
        continue;
      }
      try {
        grades.push(await postJson<Grade>(`/api/sets/${setId}/grade`, { questionId: q.id, answer: a }));
      } catch {
        grades.push(null);
      }
    }
    setGrading("");
    setResult({ grades, handedInAt: earlier?.handedInAt ?? Date.now() });
  }

  useEffect(() => {
    handInRef.current = () => void handIn();
  });

  const totalMarks = mock?.questions.reduce((a, q) => a + q.marks, 0) ?? 0;
  const mm = Math.floor(left / 60_000);
  const ss = Math.floor((left % 60_000) / 1000);

  return (
    <section className="section stack">
      <div className="row between">
        <h2 style={{ margin: 0 }}>Mock paper</h2>
        {running && <span className={`badge nums clock ${left < 5 * 60_000 ? "warn" : ""}`} role="timer">{mm}:{String(ss).padStart(2, "0")} left</span>}
      </div>

      {(!mock || result) && !gen.busy && (
        <div className="stack tight">
          <p className="muted">
            About {mockQuestionCount(minutes)} questions from across all your material, marked against a scheme. Timed, no notes: the
            closest thing to the real exam.
          </p>
          <button
            disabled={!hasSources}
            onClick={async () => {
              const paper = await gen.run({ kind: "mock", minutes });
              if (paper) setMock(paper);
            }}
          >
            {result ? "Set a new paper" : `Set a ${minutes}-minute paper`}
          </button>
        </div>
      )}
      {gen.status}

      {mock && !startedAt && !result && !gen.busy && (
        <div className="card stack">
          <p>
            Your paper is ready: {mock.questions.length} questions, {totalMarks} marks, {mock.minutes} minutes. Put your notes away and
            start the clock when you are ready.
          </p>
          <button className="primary" onClick={() => { setStartedAt(Date.now()); setNow(Date.now()); }}>Start the clock</button>
        </div>
      )}

      {mock && startedAt && !result && (
        <article className="paper">
          {mock.questions.map((q, i) => (
            <section key={q.id} className="question stack">
              <div className="row between top">
                <h3>Question {i + 1}</h3>
                <span className="marks">{q.marks} marks</span>
              </div>
              <Md text={q.question} />
              <textarea
                rows={7}
                value={answers[q.id] ?? ""}
                disabled={Boolean(grading)}
                onChange={(e) => setAnswers({ ...answers, [q.id]: e.target.value })}
                aria-label={`Answer to question ${i + 1}`}
                placeholder="Your answer. LaTeX like $V = IR$ is fine."
              />
            </section>
          ))}
          <div className="row" style={{ marginTop: 28 }}>
            <button className="primary" disabled={Boolean(grading)} onClick={() => { const blank = mock.questions.filter((q) => !(answers[q.id] ?? "").trim()).length; if (confirm(blank ? `Hand in with ${blank} question${blank === 1 ? "" : "s"} unanswered? You cannot go back.` : "Hand in your paper? You cannot go back.")) void handIn(); }}>{grading && <span className="spinner" />} Hand in</button>
            {grading && <span className="muted small">{grading}</span>}
          </div>
        </article>
      )}

      {mock && result && (
        <MockResult mock={mock} result={result} totalMarks={totalMarks} startedAt={startedAt} answers={answers} grading={grading} onRetry={() => void handIn(result)} />
      )}
    </section>
  );
}

function MockResult({ mock, result, totalMarks, startedAt, answers, grading, onRetry }: { grading: string; onRetry: () => void; mock: MockPaper; result: Result; totalMarks: number; startedAt: number | null; answers: Record<string, string> }) {
  const score = result.grades.reduce((a, g) => a + (g?.score ?? 0), 0);
  const pct = totalMarks ? Math.round((score / totalMarks) * 100) : 0;
  const used = startedAt ? Math.round((result.handedInAt - startedAt) / 60_000) : null;
  const unmarked = result.grades.filter((g) => !g).length;
  return (
    <article className="paper stack">
      <div className="row">
        <span className="score red">{score}/{totalMarks}</span>
        <span>{pct}%{used !== null && `, in ${used} of ${mock.minutes} minutes`}</span>
      </div>
      {unmarked > 0 && <p className="notice warn small">{unmarked} answer{unmarked === 1 ? "" : "s"} could not be marked because the model did not respond, so the score is not final. <button disabled={Boolean(grading)} onClick={onRetry}>{grading || "Mark again"}</button></p>}
      <p>Next, go over this paper. Redo every question where you lost marks, and ask the tutor about anything under &ldquo;Marks you missed&rdquo;.</p>
      <ul className="lines">
        {mock.questions.map((q, i) => {
          const g = result.grades[i];
          return (
            <li key={q.id}>
              <details>
                <summary><strong>Question {i + 1}</strong>, {g ? `${g.score} of ${q.marks}` : "not marked"}</summary>
                <div className="stack" style={{ marginTop: 12 }}>
                  {g?.feedback && <Md text={g.feedback} />}
                  <Md text={q.question} />
                  <div>
                    <p className="muted small" style={{ marginBottom: 4 }}>You wrote</p>
                    <Md text={answers[q.id]?.trim() || "_(blank)_"} />
                  </div>
                  {g && g.missing.length > 0 && (
                    <div className="notice warn small">
                      <strong>Marks you missed</strong>
                      <ul>{g.missing.map((m, k) => <li key={k}><Md text={m} inline /></li>)}</ul>
                    </div>
                  )}
                  <Cite c={q.citation} />
                </div>
              </details>
            </li>
          );
        })}
      </ul>
    </article>
  );
}

/* ---------- page ---------- */

export function ExamView({ setId, info, daysLeft, plan, triage, mock, hasSources, hasCards }: {
  setId: string;
  info: ExamInfo | null;
  daysLeft: number | null;
  plan: PlanDay[];
  triage: Triage | null;
  mock: MockPaper | null;
  hasSources: boolean;
  hasCards: boolean;
}) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const today = plan[0];
  const asTasks = (d: PlanDay) => d.tasks.map((task) => ({ setId, date: d.date, task }));
  const heading = daysLeft === null ? "Exam plan" : daysLeft < 0 ? "Your exam date has passed" : daysLeft === 0 ? "Exam today. Good luck!" : `${daysLeft} day${daysLeft === 1 ? "" : "s"} to go`;

  return (
    <>
      <PageHead
        title={heading}
        sub={
          info
            ? `Exam on ${new Date(`${info.date}T00:00`).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" })}, with ${info.minutesPerDay} minutes a day.`
            : "Give your exam date and get a plan for every day until then, built from what you have not learned yet and your weakest topics."
        }
      >
        {info && !editing && <button onClick={() => setEditing(true)}>Change</button>}
      </PageHead>
      <div className="read">
        {(!info || editing) && <ExamForm setId={setId} info={info} onDone={() => { setEditing(false); router.refresh(); }} />}
        {info && !hasCards && (
          <p className="notice" style={{ marginBottom: 20 }}>
            <Link href={`/sets/${setId}/cards`}>Choose some flashcards first</Link>. The plan uses them to see what you know.
          </p>
        )}

        {today && (
          <section className={editing ? "section" : ""}>
            <div className="row between">
              <h2 style={{ margin: 0 }}>Today</h2>
              <span className="muted">about {today.minutes} min</span>
            </div>
            <TaskList tasks={asTasks(today)} />
          </section>
        )}

        {info && triage && triage.rows.length > 1 && (daysLeft ?? 0) >= 2 && <ShortOfTime setId={setId} info={info} triage={triage} />}

        {info && <MockExam setId={setId} mock={mock} minutes={info.mockMinutes} hasSources={hasSources} />}

        {plan.length > 1 && (
          <section className="section">
            <h2>Coming up</h2>
            <ul className="lines">
              {plan.slice(1).map((d) => (
                <li key={d.date}>
                  <details>
                    <summary>
                      {d.label.split(" · ")[0]}
                      <span className="muted">, {d.tasks.some((t) => t.kind === "mock") ? "mock paper, " : ""}{d.minutes} min</span>
                    </summary>
                    <div style={{ padding: "8px 0 0 18px" }}><TaskList tasks={asTasks(d)} checkable={false} /></div>
                  </details>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </>
  );
}
