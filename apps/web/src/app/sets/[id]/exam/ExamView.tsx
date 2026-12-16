"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Cite } from "@/components/Cite";
import { useGenerate } from "@/components/Generate";
import { Md } from "@/components/Md";
import { postJson } from "@/lib/client";
import { mockQuestionCount, type ExamInfo, type PlanDay } from "@/lib/exam";
import type { Grade, MockPaper, TestQuestion } from "@/lib/generate";

/* ---------- small localStorage store (per device, survives reloads) ---------- */

const EVENT = "openchalk-local";
function subscribe(cb: () => void) {
  window.addEventListener("storage", cb);
  window.addEventListener(EVENT, cb);
  return () => {
    window.removeEventListener("storage", cb);
    window.removeEventListener(EVENT, cb);
  };
}
function useLocal<T>(key: string, fallback: T): [T, (v: T) => void] {
  const raw = useSyncExternalStore(subscribe, () => localStorage.getItem(key), () => null);
  const value = raw === null ? fallback : (JSON.parse(raw) as T);
  const set = (v: T) => {
    localStorage.setItem(key, JSON.stringify(v));
    window.dispatchEvent(new Event(EVENT));
  };
  return [value, set];
}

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
      {error && <p className="notice bad small" style={{ width: "100%" }}>{error}</p>}
    </form>
  );
}

/* ---------- the plan ---------- */

function DayTasks({ setId, day, checkable }: { setId: string; day: PlanDay; checkable: boolean }) {
  const [done, setDone] = useLocal<number[]>(`openchalk:plan:${setId}:${day.date}`, []);
  return (
    <ul className="plan-tasks">
      {day.tasks.map((t, i) => {
        const isDone = done.includes(i);
        return (
          <li key={i} className={isDone ? "done" : ""}>
            {checkable && t.minutes > 0 && (
              <input type="checkbox" checked={isDone} aria-label={`Done: ${t.title}`} onChange={() => setDone(isDone ? done.filter((x) => x !== i) : [...done, i])} />
            )}
            <span style={{ flex: 1 }}>{t.tab ? <Link href={`/sets/${setId}${t.tab}`}>{t.title}</Link> : t.title}</span>
            {t.minutes > 0 && <span className="muted small">{t.minutes} min</span>}
          </li>
        );
      })}
    </ul>
  );
}

/* ---------- mock exam ---------- */

type Result = { grades: (Grade | null)[]; handedInAt: number };

function MockExam({ setId, mock: initial, minutes, hasSources }: { setId: string; mock: MockPaper | null; minutes: number; hasSources: boolean }) {
  const [mock, setMock] = useState(initial);
  const gen = useGenerate<TestQuestion[]>(setId);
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

  async function handIn() {
    if (!mock) return;
    const grades: (Grade | null)[] = [];
    for (let i = 0; i < mock.questions.length; i++) {
      const q = mock.questions[i];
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
    setResult({ grades, handedInAt: Date.now() });
  }

  useEffect(() => {
    handInRef.current = () => void handIn();
  });

  const totalMarks = mock?.questions.reduce((a, q) => a + q.marks, 0) ?? 0;
  const mm = Math.floor(left / 60_000);
  const ss = Math.floor((left % 60_000) / 1000);

  return (
    <div className="card stack">
      <div className="row between">
        <h3 style={{ margin: 0 }}>Mock exam</h3>
        {running && <span className={`badge ${left < 5 * 60_000 ? "warn" : ""}`} aria-live="polite">{mm}:{String(ss).padStart(2, "0")} left</span>}
      </div>

      {(!mock || result) && !gen.busy && (
        <div className="row">
          <button
            className={result ? "" : "primary"}
            disabled={!hasSources}
            onClick={async () => {
              const qs = await gen.run({ kind: "mock", minutes });
              if (qs) setMock({ generatedAt: new Date().toISOString(), minutes, questions: qs });
            }}
          >
            {result ? "Set a new paper" : `Set a ${minutes}-minute paper`}
          </button>
          <span className="muted small">
            About {mockQuestionCount(minutes)} questions from across all your material, marked against a scheme. Timed, no notes: the
            closest thing to the real exam.
          </span>
        </div>
      )}
      {gen.status}

      {mock && !startedAt && !result && !gen.busy && (
        <div className="notice stack">
          <span>
            Your paper is ready: {mock.questions.length} questions, {totalMarks} marks, {mock.minutes} minutes. Put your notes away and
            start the clock when you are ready.
          </span>
          <div className="row">
            <button className="primary" onClick={() => { setStartedAt(Date.now()); setNow(Date.now()); }}>Start the clock</button>
          </div>
        </div>
      )}

      {mock && startedAt && !result && (
        <div className="stack">
          {mock.questions.map((q, i) => (
            <div key={q.id} className="stack">
              <strong>Q{i + 1}. ({q.marks} marks)</strong>
              <Md text={q.question} />
              <textarea
                rows={6}
                value={answers[q.id] ?? ""}
                disabled={Boolean(grading)}
                onChange={(e) => setAnswers({ ...answers, [q.id]: e.target.value })}
                placeholder="Your answer. LaTeX like $V = IR$ is fine."
              />
            </div>
          ))}
          <div className="row">
            <button className="primary" disabled={Boolean(grading)} onClick={handIn}>{grading && <span className="spinner" />} Hand in</button>
            {grading && <span className="muted small">{grading}</span>}
          </div>
        </div>
      )}

      {mock && result && (
        <MockResult mock={mock} result={result} totalMarks={totalMarks} startedAt={startedAt} answers={answers} />
      )}
    </div>
  );
}

function MockResult({ mock, result, totalMarks, startedAt, answers }: { mock: MockPaper; result: Result; totalMarks: number; startedAt: number | null; answers: Record<string, string> }) {
  const score = result.grades.reduce((a, g) => a + (g?.score ?? 0), 0);
  const pct = totalMarks ? Math.round((score / totalMarks) * 100) : 0;
  const used = startedAt ? Math.round((result.handedInAt - startedAt) / 60_000) : null;
  const unmarked = result.grades.filter((g) => !g).length;
  return (
    <div className="stack">
      <div className="row">
        <span style={{ fontSize: "1.8rem", fontWeight: 700 }}>{score}/{totalMarks}</span>
        <span className="badge">{pct}%</span>
        {used !== null && <span className="muted small">in {used} of {mock.minutes} minutes</span>}
      </div>
      {unmarked > 0 && <p className="notice warn small">{unmarked} answer{unmarked === 1 ? "" : "s"} could not be marked (the model did not respond). Mark them in Written test.</p>}
      <p className="muted small">Next: go over this paper. Redo every question where you lost marks, and ask the tutor about anything in &ldquo;Marks you missed&rdquo;.</p>
      {mock.questions.map((q, i) => {
        const g = result.grades[i];
        return (
          <details key={q.id} className="card">
            <summary>
              <strong>Q{i + 1}</strong> · {g ? `${g.score}/${q.marks}` : "not marked"} · <span className="muted">{g?.feedback ? <Md text={g.feedback} inline /> : null}</span>
            </summary>
            <div className="stack" style={{ marginTop: 8 }}>
              <div className="row between"><span /><Cite c={q.citation} /></div>
              <Md text={q.question} />
              <div className="muted small">Your answer:</div>
              <Md text={answers[q.id]?.trim() || "_(blank)_"} />
              {g && g.missing.length > 0 && (
                <div className="notice warn small">
                  <strong>Marks you missed:</strong>
                  <ul>{g.missing.map((m, k) => <li key={k}><Md text={m} inline /></li>)}</ul>
                </div>
              )}
            </div>
          </details>
        );
      })}
    </div>
  );
}

/* ---------- page ---------- */

export function ExamView({ setId, info, daysLeft, plan, mock, hasSources, hasCards }: {
  setId: string;
  info: ExamInfo | null;
  daysLeft: number | null;
  plan: PlanDay[];
  mock: MockPaper | null;
  hasSources: boolean;
  hasCards: boolean;
}) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const today = plan[0];

  return (
    <div className="stack" style={{ maxWidth: 860 }}>
      {!info || editing ? (
        <>
          {!info && <p className="muted">Tell OpenChalk when your exam is. You get a plan for every day until then, built from what you have not learned yet and your weakest topics, with timed mock papers along the way.</p>}
          <ExamForm setId={setId} info={info} onDone={() => { setEditing(false); router.refresh(); }} />
        </>
      ) : (
        <div className="row between">
          <div>
            <h2 style={{ margin: 0 }}>{daysLeft === null || daysLeft < 0 ? "Your exam date has passed" : daysLeft === 0 ? "Exam today. Good luck!" : `${daysLeft} day${daysLeft === 1 ? "" : "s"} to go`}</h2>
            <span className="muted small">Exam on {info.date} · {info.minutesPerDay} min a day</span>
          </div>
          <button className="ghost" onClick={() => setEditing(true)}>Change</button>
        </div>
      )}

      {info && !hasCards && <p className="notice small">Make some flashcards first (Flashcards tab, Suggest new cards). The plan uses them to see what you know.</p>}

      {today && (
        <div className="card stack">
          <div className="row between">
            <h3 style={{ margin: 0 }}>{today.label}</h3>
            <span className="muted small">about {today.minutes} min</span>
          </div>
          <DayTasks setId={setId} day={today} checkable />
        </div>
      )}

      {info && <MockExam setId={setId} mock={mock} minutes={info.mockMinutes} hasSources={hasSources} />}

      {plan.length > 1 && (
        <div className="stack">
          <h3 style={{ margin: 0 }}>Coming up</h3>
          {plan.slice(1).map((d) => (
            <details key={d.date} className="card">
              <summary className="row between">
                <span>{d.label}</span>
                <span className="muted small">{d.tasks.some((t) => t.kind === "mock") ? "Mock exam · " : ""}{d.minutes} min</span>
              </summary>
              <DayTasks setId={setId} day={d} checkable={false} />
            </details>
          ))}
        </div>
      )}
    </div>
  );
}
