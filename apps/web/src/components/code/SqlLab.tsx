"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { Icon } from "@/components/Icon";
import { postJson } from "@/lib/client";
import type { Problem } from "@/lib/code/problems/types";
import { runJob, Stopped, stopRunning, warmUp } from "@/lib/code/runner";
import { columnName, rowsText, sqlStory, tablesOf, type SqlResult, type SqlRun, type SqlStep } from "@/lib/code/sql";
import { Editor } from "./Editor";
import { AskForm, backOn, Brief, Later, TutorSays, useKept, Wrong } from "./parts";
import { Rows } from "./Rows";
import { SqlPlayer } from "./SqlPlayer";
import { useHelp } from "./useHelp";

const DEMO = `-- Marks per course: press "Watch it run"
CREATE TABLE student (id INTEGER PRIMARY KEY, name TEXT);
CREATE TABLE marks (student INTEGER, course TEXT, marks INTEGER);

INSERT INTO student VALUES (1, 'Asha'), (2, 'Ravi'), (3, 'Meera');
INSERT INTO marks VALUES
  (1, 'Databases', 88), (1, 'Networks', 91),
  (2, 'Databases', 54), (3, 'Networks', 72), (3, 'Databases', 79);

SELECT s.name, COUNT(*) AS courses, AVG(m.marks) AS average
FROM student s
JOIN marks m ON m.student = s.id
WHERE m.marks >= 60
GROUP BY s.id, s.name
ORDER BY average DESC;
`;

interface Watching {
  steps: SqlStep[];
  code: string;
  title: string;
}

/** Like Workspace, for SQL: small tables, a query, and the steps a database takes for it. */
export function SqlLab({ id, problem, saved, due, solved, next }: {
  id: string;
  problem?: Problem;
  saved?: string;
  due?: number | null;
  solved: boolean;
  next?: { id: string; title: string };
}) {
  const router = useRouter();
  const task = problem?.sql;
  const [code, setCode] = useState(saved ?? problem?.start ?? DEMO);
  const [busy, setBusy] = useState<"" | "run" | "watch">("");
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");
  const [bad, setBad] = useState<number | null>(null);
  const [lines, setLines] = useState<[number, number] | null>(null);
  const [watching, setWatching] = useState<Watching | null>(null);
  const [ran, setRan] = useState<SqlRun | null>(null);
  const [results, setResults] = useState<SqlResult[] | null>(null);
  const [back, setBack] = useState<number | null>(null);
  const [looked, setLooked] = useState(false);
  const [again, setAgain] = useState(solved && !!due);
  const { help, ask, close } = useHelp();
  const { save, keep, remove } = useKept(id, setError);

  const said = useRef<HTMLElement>(null);
  const asked = help?.title;
  useEffect(() => {
    if (asked) said.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [asked]);
  // Python, with SQLite in it, is large, so it loads while the student reads.
  useEffect(() => warmUp(), []);

  const change = (to: string) => {
    setCode(to);
    setWatching(null);
    setBad(null);
    setLines(null);
    keep(to);
  };
  const work = useCallback(async <T,>(what: typeof busy, job: () => Promise<T>): Promise<T | null> => {
    setBusy(what);
    setError("");
    try {
      const r = await job();
      setLoaded(true);
      return r;
    } catch (e) {
      if (!(e instanceof Stopped)) setError((e as Error).message);
      return null;
    } finally {
      setBusy("");
    }
  }, []);

  async function run() {
    if (busy) return;
    save();
    setWatching(null);
    setBad(null);
    close();
    if (!task) {
      const r = await work("run", () => runJob({ job: "sql-run", code }));
      setRan(r);
      setBad(r?.error?.line ?? null);
      return;
    }
    setResults(null);
    const r = await work("run", () => runJob({ job: "sql-test", code, sets: task.sets.map((s, i) => ({ tables: tablesOf(task, i), out: s.out })), cols: task.cols, ordered: !!task.ordered }));
    if (!r) return;
    setResults(r.results);
    setBad(r.results.find((x) => x.error)?.error?.line ?? null);
    if (r.results.length < task.sets.length || !r.results.every((x) => x.ok)) return;
    postJson<{ passes: number; passedAt: string }>("/api/code", { id, code, passed: true, looked }, "PUT")
      .then((w) => {
        setBack(backOn(w));
        setAgain(false);
      })
      .catch((e) => setError((e as Error).message));
  }

  const stuck = results?.findIndex((r) => !r.ok) ?? -1;
  const steps = (source: string, set: number) => runJob({ job: "sql-steps", code: source, ...(task && { tables: tablesOf(task, set) }) });
  async function watch(set = Math.max(stuck, 0), source = code, title = "Your query") {
    if (busy) return;
    save();
    setBad(null);
    const r = await work("watch", () => steps(source, set));
    if (!r) return;
    if (r.error) {
      setBad(r.error.line);
      if (task) setResults([{ ok: false, error: r.error }]);
      else setRan({ ok: false, results: [], tables: [], error: r.error });
      return;
    }
    setWatching({ steps: r.steps, code: source, title: set ? `${title}, on set ${set + 1}` : title });
  }

  /* ---------- the tutor ---------- */
  async function whyWrong() {
    if (!task || stuck < 0) return;
    await ask("Where it goes wrong", async () => {
      const r = results![stuck];
      const played = r.error ? null : await steps(code, stuck).catch(() => null);
      const facts = [
        r.error ? `It stopped with: ${r.error.text}${r.error.line ? ` on line ${r.error.line}` : ""}.` : `It gave:\n${rowsText(r.cols!, r.rows!)}`,
        `Wanted (${task.cols.join(", ")}):\n${rowsText(task.cols, task.sets[stuck].out)}`,
        r.note ?? "",
        played?.steps.length ? `The steps:\n${sqlStory(played.steps)}` : "",
      ].filter(Boolean).join("\n\n").slice(0, 7900);
      return { id, kind: "wrong", code, facts };
    });
  }
  const shown = watching?.code ?? code;
  function send(question: string) {
    const last = ran?.results.at(-1);
    const facts = watching ? sqlStory(watching.steps) : last ? `It gave:\n${rowsText(last.cols, last.rows)}` : ran?.error?.text;
    void ask(question, () => ({ id, kind: "ask", code: shown, question, facts: facts?.slice(0, 7900) }));
  }

  const passed = !!results && !!task && results.length === task.sets.length && results.every((r) => r.ok);
  const broken = results?.length === 1 ? results[0].error : undefined;
  const warn = results?.[0]?.warn;
  const foreign = !!watching && watching.code !== code;
  const answer = help && <TutorSays help={help} close={close} box={said} />;
  const form = <AskForm onAsk={send} onExplain={problem ? undefined : () => void ask("What this query does", () => ({ id, kind: "explain", code }))} />;
  return (
    <main className={`lab${watching ? " watching" : ""}`} id="main" tabIndex={-1}>
      <div className="lab-side">
        {watching && (
          <SqlPlayer key={watching.title + watching.code} steps={watching.steps} title={watching.title} onLines={setLines} onClose={() => {
            setWatching(null);
            setLines(null);
          }} onAsk={(facts) => void ask("Why this step", () => ({ id, kind: "step", code: watching.code, facts }))} />
        )}
        {!watching && answer}
        {problem && task && !watching && (
          <Brief problem={problem} lang="sql" solved={solved} due={due} again={again} onAgain={() => {
            change(problem.start);
            setResults(null);
            setAgain(false);
          }} looked={looked} onLook={() => setLooked(true)} answer={{ busy: !!busy, watch: () => void watch(Math.max(stuck, 0), problem.solution, "One answer, running") }} note="There is often more than one good query.">
            <div className="tables">
              {tablesOf(task, 0).map((t) => <Rows key={t.name} name={t.name} cols={t.cols.map(columnName)} rows={t.rows} />)}
              <div className="wanted"><Rows name={`What should come out${task.ordered ? ", in this order" : ""}`} cols={task.cols} rows={task.sets[0].out} /></div>
            </div>
          </Brief>
        )}
        {!problem && !watching && (
          <section className="brief">
            <p>Make tables and ask them anything. <b>Watch it run</b> plays your last query in the order a database works it out: FROM and the joins, WHERE, GROUP BY, HAVING, SELECT, ORDER BY, with the rows at every step.</p>
            <p className="muted small">It runs on this device, in SQLite. Each run starts with no tables, so keep the lines that make them.</p>
          </section>
        )}
        {!watching && form}
      </div>

      <div className="lab-main">
        <Editor code={shown} lang="sql" readOnly={foreign} onChange={change} onRun={() => void run()} line={watching ? lines?.[0] : null} to={lines?.[1]} bad={watching ? null : bad} label={foreign ? "One answer" : "Your query"} />
        <div className="lab-bar">
          <button className="primary" disabled={!!busy || foreign} onClick={() => void run()} title="Ctrl + Enter">{busy === "run" ? <span className="spinner" /> : <Icon name="check" />} {task ? "Check it" : "Run"}</button>
          <button disabled={!!busy || foreign} onClick={() => void watch()}>{busy === "watch" ? <span className="spinner" /> : <Icon name="play" />} Watch it run</button>
          {busy && <button className="ghost" onClick={stopRunning}>Stop</button>}
          {busy && !loaded && <span className="muted small" role="status">Starting SQLite. Only the first run waits for this.</span>}
          <span className="grow" />
          {problem && code !== problem.start && !busy && <button className="ghost" onClick={() => {
            if (!confirm("Clear what you wrote and begin again?")) return;
            change(problem.start);
            setResults(null);
          }}>Start over</button>}
          {!problem && saved !== undefined && !busy && <button className="ghost" onClick={async () => {
            if (!confirm("Delete this script?")) return;
            await remove();
            router.push("/code");
          }}><Icon name="bin" /> Delete</button>}
        </div>

        {watching && answer}
        {watching && form}
        {error && <p className="notice bad" role="alert">{error}</p>}

        {ran && !watching && (
          <section className="outcome" aria-live="polite">
            {ran.error && <Wrong error={ran.error} />}
            {ran.results.map((r, i) => <Rows key={i} name={`Line ${r.line}`} cols={r.cols} rows={r.rows} n={r.n} />)}
            {ran.ok && !ran.results.length && <p className="muted">It ran. Nothing was asked for: end with a SELECT to see rows.</p>}
            {ran.tables.length > 0 && (
              <details>
                <summary>The tables afterwards</summary>
                <div className="tables">{ran.tables.map((t) => <Rows key={t.name} {...t} />)}</div>
              </details>
            )}
          </section>
        )}

        {task && results && (
          <section className="results" aria-live="polite">
            <h2 className={passed ? "yes" : ""}>{passed ? "Right, on every set of rows" : broken ? "It does not run yet" : stuck > 0 ? "Right for these rows, not for others" : "Not yet"}</h2>
            {passed && warn && <p className="notice warn">SQLite lets <code>{warn}</code> stand beside a total and takes it from any row of the group. Most databases refuse that. In an exam, put it into GROUP BY as well.</p>}
            {passed && <Later looked={looked} back={back} next={next} />}
            {broken ? <Wrong error={broken} /> : !passed && stuck >= 0 && <Compare task={task} set={stuck} result={results[stuck]} />}
            {!passed && (
              <div className="row">
                {!broken && <button disabled={!!busy} onClick={() => void watch(stuck)}><Icon name="play" /> Watch it on these rows</button>}
                <button onClick={() => void whyWrong()} disabled={!!busy || help?.busy}><Icon name="chat" /> Where does mine go wrong?</button>
              </div>
            )}
          </section>
        )}
      </div>
    </main>
  );
}

/** What came out next to what should. */
function Compare({ task, set, result: r }: { task: NonNullable<Problem["sql"]>; set: number; result: SqlResult }) {
  return (
    <>
      {r.note && <p>{r.note}</p>}
      {r.error ? <Wrong error={r.error} /> : (
        <div className="compare">
          <Rows name="Yours" cols={r.cols ?? []} rows={r.rows ?? []} n={r.n} marks={r.extra} mark="should not be here" />
          <Rows name="Wanted" cols={task.cols} rows={task.sets[set].out} marks={r.missing} mark="missing in yours" />
        </div>
      )}
      {set > 0 && (
        <details open>
          <summary>The tables it was tried on</summary>
          <div className="tables">{tablesOf(task, set).map((t) => <Rows key={t.name} name={t.name} cols={t.cols.map(columnName)} rows={t.rows} />)}</div>
        </details>
      )}
    </>
  );
}
