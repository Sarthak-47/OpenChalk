"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { Icon } from "@/components/Icon";
import { postJson } from "@/lib/client";
import { costWord, DOUBLED, fitCost, slower } from "@/lib/code/growth";
import { OPEN_WITH } from "@/lib/code/open";
import type { Problem } from "@/lib/code/problems/types";
import { runJob, Stopped, stopRunning, TooLong, wantsNumpy, warmUp, type RunResult, type TestResult } from "@/lib/code/runner";
import { story, viewsOf, type Trace } from "@/lib/code/trace";
import { callText, python } from "@/lib/code/words";
import { Editor } from "./Editor";
import { AskForm, backOn, Brief, Later, TutorSays, useKept, Wrong } from "./parts";
import { Player } from "./Player";
import { useHelp } from "./useHelp";

const DEMO = `# Bubble sort: press "Watch it run"
def bubble_sort(a):
    for end in range(len(a) - 1, 0, -1):
        for i in range(end):
            if a[i] > a[i + 1]:
                a[i], a[i + 1] = a[i + 1], a[i]
    return a


print(bubble_sort([5, 2, 4, 1, 3]))
`;

interface Watching {
  trace: Trace;
  code: string;
  title: string;
}
type Grown = { points: [number, number][]; cost: ReturnType<typeof fitCost> } | null;

export function Workspace({ id, problem, saved, due, solved, next }: {
  id: string;
  problem?: Problem;
  saved?: string;
  /** When a solved problem is worth doing again. */
  due?: number | null;
  solved: boolean;
  next?: { id: string; title: string };
}) {
  const router = useRouter();
  const [code, setCode] = useState(saved ?? problem?.start ?? DEMO);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState<"" | "run" | "watch" | "check">("");
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");
  const [bad, setBad] = useState<number | null>(null);
  const [line, setLine] = useState<number | null>(null);
  const [watching, setWatching] = useState<Watching | null>(null);
  const [ran, setRan] = useState<RunResult | null>(null);
  const [results, setResults] = useState<TestResult[] | null>(null);
  const [hung, setHung] = useState<number | null>(null);
  const [grown, setGrown] = useState<Grown>(null);
  const [back, setBack] = useState<number | null>(null);
  const [looked, setLooked] = useState(false);
  const [again, setAgain] = useState(solved && !!due);
  const { help, ask, close } = useHelp();

  const said = useRef<HTMLElement>(null);
  const asked = help?.title;
  useEffect(() => {
    if (asked) said.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [asked]);

  /* ---------- keeping it ---------- */
  const { save, keep, remove } = useKept(id, setError);
  const change = (to: string) => {
    setCode(to);
    setWatching(null);
    setBad(null);
    setLine(null);
    keep(to);
  };

  /* ---------- running it ---------- */
  const work = useCallback(async <T,>(what: typeof busy, job: () => Promise<T>): Promise<T | null> => {
    setBusy(what);
    setError("");
    try {
      const r = await job();
      setLoaded(true);
      return r;
    } catch (e) {
      if (e instanceof TooLong && e.test !== undefined) setHung(e.test);
      else if (!(e instanceof Stopped)) setError((e as Error).message);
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
    setHung(null);
    setGrown(null);
    close();
    if (!problem) {
      setRan(null);
      const r = await work("run", () => runJob({ job: "run", code, input }));
      setRan(r);
      setBad(r?.error?.line ?? null);
      return;
    }
    setResults(null);
    const r = await work("run", () => runJob({ job: "test", code, spec: problem.spec, tests: problem.tests }));
    if (!r) return;
    setResults(r.results);
    setBad(r.results.find((x) => x.error)?.error?.line ?? null);
    if (r.results.length < problem.tests.length || !r.results.every((x) => x.ok)) return;
    postJson<{ passes: number; passedAt: string }>("/api/code", { id, code, passed: true, looked }, "PUT")
      .then((r) => {
        setBack(backOn(r));
        setAgain(false);
      })
      .catch((e) => setError((e as Error).message));
    const { make } = problem;
    if (problem.cost === "2ⁿ" || !make) return;
    const g = await work("check", () => runJob({ job: "grow", code, spec: problem.spec, make, sizes: problem.sizes ?? [16, 32, 64, 128, 256], most: 4_000_000 })).catch(() => null);
    setHung(null);
    if (g && !g.error) setGrown({ points: g.points, cost: fitCost(g.points) });
  }

  const record = (source: string, test?: number) => (problem ? runJob({ job: "trace", code: source, spec: problem.spec, test: problem.tests[test ?? 0] }) : runJob({ job: "trace", code: source, input }));

  async function watch(test?: number, source = code, title?: string) {
    if (busy) return;
    save();
    setBad(null);
    const failing = results?.findIndex((r) => !r.ok) ?? -1;
    const n = test ?? (hung ?? (failing >= 0 ? failing : 0));
    const trace = await work("watch", () => record(source, n));
    if (!trace) return;
    if (!trace.steps.length && trace.error) {
      // It could not even start: there is nothing to draw.
      setBad(trace.error.line);
      if (problem) setResults([{ ok: false, error: trace.error }]);
      else setRan({ ok: false, out: "", error: trace.error });
      return;
    }
    setWatching({ trace, code: source, title: title ?? (problem ? callText(problem.spec, problem.tests[n]) : "Your program") });
  }

  // Python is large, so it loads while the student reads.
  useEffect(() => {
    warmUp(code);
    let open = false;
    try {
      open = sessionStorage.getItem(OPEN_WITH) === id;
    } catch {
      /* no storage here */
    }
    if (!open) return;
    // Came from "Watch it run" in a chat.
    const t = setTimeout(() => {
      sessionStorage.removeItem(OPEN_WITH);
      void watch();
    }, 0);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, as the page opens
  }, []);

  const shown = watching?.code ?? code;

  /* ---------- the tutor ---------- */
  const fail = results?.findIndex((r) => !r.ok) ?? -1;
  const stuck = hung ?? (fail >= 0 ? fail : null);
  async function whyWrong() {
    if (!problem || stuck === null) return;
    await ask("Where it goes wrong", async () => {
      const t = problem.tests[stuck], r = results?.[stuck];
      const trace = await record(code, stuck).catch(() => null);
      const facts = [
        `Test: ${callText(problem.spec, t)}`,
        `Wanted: ${python(t.out)}`,
        hung !== null ? "It never ended." : r?.error ? `It stopped with ${r.error.text}${r.error.line ? ` on line ${r.error.line}` : ""}.` : `It gave: ${r?.got}`,
        trace?.steps.length ? `The run:\n${story(trace, viewsOf(trace), code)}` : "",
      ].filter(Boolean).join("\n").slice(0, 7900);
      return { id, kind: "wrong", code, facts };
    });
  }
  function send(q: string) {
    const t = watching?.trace;
    const facts = t ? story(t, viewsOf(t), watching.code) : ran ? `It printed:\n${ran.out.slice(0, 1500)}${ran.error ? `\nIt stopped with ${ran.error.text}` : ""}` : undefined;
    void ask(q, () => ({ id, kind: "ask", code: shown, question: q, facts: facts?.slice(0, 7900) }));
  }

  const passed = !!results && !!problem && results.length === problem.tests.length && results.every((r) => r.ok);
  const foreign = !!watching && watching.code !== code;
  // Beside the board while it plays, so that both are in view. Otherwise above the task.
  const answer = help && <TutorSays help={help} close={close} box={said} />;
  const form = <AskForm onAsk={send} onExplain={problem ? undefined : () => void ask("What this program does", () => ({ id, kind: "explain", code }))} />;
  return (
    <main className={`lab${watching ? " watching" : ""}`} id="main" tabIndex={-1}>
      <div className="lab-side">
        {watching && (
          <Player key={watching.title + watching.code} trace={watching.trace} code={watching.code} title={watching.title} onLine={setLine} onClose={() => {
            setWatching(null);
            setLine(null);
          }} onAsk={(facts) => void ask("Why this line", () => ({ id, kind: "step", code: watching.code, facts }))} />
        )}
        {!watching && answer}
        {problem && !watching && (
          <Brief problem={problem} solved={solved} due={due} again={again} onAgain={() => {
            change(problem.start);
            setResults(null);
            setAgain(false);
          }} looked={looked} onLook={() => setLooked(true)} answer={{ busy: !!busy, watch: () => void watch(stuck ?? 0, problem.solution, "One answer, running") }} note={`${costWord(problem.cost)}. ${DOUBLED[problem.cost]}`}>
            <div className="example">
              {problem.tests.slice(0, 2).map((t, i) => <p key={i}><code>{callText(problem.spec, t)}</code> <span>gives</span> <code>{python(t.out)}</code></p>)}
            </div>
          </Brief>
        )}
        {!problem && !watching && (
          <section className="brief">
            <p>Write any Python here. <b>Watch it run</b> draws it on the board line by line: lists with their pointers, trees, linked lists, graphs and the calls of a recursive function.</p>
            <p className="muted small">It runs on this device, with Python&apos;s own library and numpy. Other packages are not included.</p>
          </section>
        )}
        {!watching && form}
      </div>

      <div className="lab-main">
        <Editor code={shown} readOnly={foreign} onChange={change} onRun={() => void run()} line={watching ? line : null} bad={watching ? null : bad} label={foreign ? "One answer" : "Your code"} />
        <div className="lab-bar">
          <button className="primary" disabled={!!busy || foreign} onClick={() => void run()} title="Ctrl + Enter">{busy === "run" ? <span className="spinner" /> : <Icon name="check" />} {problem ? "Run the tests" : "Run"}</button>
          <button disabled={!!busy || foreign} onClick={() => void watch()}>{busy === "watch" ? <span className="spinner" /> : <Icon name="play" />} Watch it run</button>
          {busy && <button className="ghost" onClick={stopRunning}>Stop</button>}
          {busy && !loaded && <span className="muted small" role="status">Starting Python{wantsNumpy(code) && " and numpy"}. Only the first run waits for this.</span>}
          <span className="grow" />
          {problem && code !== problem.start && !busy && <button className="ghost" onClick={() => {
            if (!confirm("Clear what you wrote and begin again?")) return;
            change(problem.start);
            setResults(null);
          }}>Start over</button>}
          {!problem && saved !== undefined && !busy && <button className="ghost" onClick={async () => {
            if (!confirm("Delete this program?")) return;
            await remove();
            router.push("/code");
          }}><Icon name="bin" /> Delete</button>}
        </div>

        {watching && answer}
        {watching && form}
        {error && <p className="notice bad" role="alert">{error}</p>}

        {!problem && (
          <details className="stdin">
            <summary>Input for the program</summary>
            <textarea value={input} onChange={(e) => setInput(e.target.value)} rows={3} aria-label="Input for the program" placeholder="One line for each input()" />
          </details>
        )}
        {ran && (
          <section aria-live="polite">
            {ran.out ? <pre className="printout">{ran.out}</pre> : ran.ok && <p className="muted">It ran and printed nothing.</p>}
            {ran.cut && <p className="notice warn">It printed a great deal, so it was stopped there.</p>}
            {ran.error && <Wrong error={ran.error} />}
          </section>
        )}

        {problem && hung !== null && (
          <section className="notice bad" aria-live="polite">
            <p><b>{callText(problem.spec, problem.tests[hung])}</b> never finished. Some loop does not reach its end.</p>
            <div className="row">
              <button onClick={() => void watch(hung)} disabled={!!busy}><Icon name="play" /> Watch it</button>
              <button onClick={() => void whyWrong()} disabled={!!busy}>Why?</button>
            </div>
          </section>
        )}
        {problem && results && (
          <section className="results" aria-live="polite">
            <h2 className={passed ? "yes" : ""}>{passed ? `All ${results.length} tests pass` : results[0].error?.line !== undefined && results.length === 1 ? "It does not run yet" : `${results.filter((r) => r.ok).length} of ${problem.tests.length} tests pass`}</h2>
            {passed && <Passed problem={problem} grown={grown} measuring={busy === "check"} looked={looked} back={back} next={next} />}
            {!passed && results.length === 1 && results[0].error && problem.tests.length > 1 ? <Wrong error={results[0].error} /> : (
              <ul>
                {results.map((r, i) => (
                  <li key={i} className={r.ok ? "ok" : "bad"}>
                    <Icon name={r.ok ? "check" : "cross"} />
                    <div>
                      <code>{callText(problem.spec, problem.tests[i])}</code>
                      {!r.ok && (
                        <>
                          {r.error ? <Wrong error={r.error} /> : <p>gives <code>{r.got}</code>, should be <code>{python(problem.tests[i].out)}</code></p>}
                          {r.note && <p className="small">{r.note}</p>}
                          {r.out && <pre className="printout">{r.out}</pre>}
                        </>
                      )}
                    </div>
                    <button className="ghost" disabled={!!busy} onClick={() => void watch(i)} aria-label={`Watch test ${i + 1}`}><Icon name="play" /> Watch</button>
                  </li>
                ))}
              </ul>
            )}
            {!passed && <button onClick={() => void whyWrong()} disabled={!!busy || help?.busy}><Icon name="chat" /> Where does mine go wrong?</button>}
          </section>
        )}
      </div>
    </main>
  );
}

function Passed({ problem, grown, measuring, looked, back, next }: { problem: Problem; grown: Grown; measuring: boolean; looked: boolean; back: number | null; next?: { id: string; title: string } }) {
  const slow = grown?.cost && slower(grown.cost, problem.cost);
  return (
    <div className="passed">
      {measuring && <p className="muted small"><span className="spinner" /> Measuring how its work grows</p>}
      {grown?.cost && (
        <div className="growth">
          <Curve points={grown.points} />
          <p>
            <b>Yours grows like {costWord(grown.cost)}.</b> {DOUBLED[grown.cost]}{" "}
            {slow ? <>It is right, but it can be faster: {costWord(problem.cost)} is possible here.</> : problem.cost !== "1" && "That is as good as the answer we have."}
          </p>
        </div>
      )}
      <Later looked={looked} back={back} next={next} />
    </div>
  );
}

/** Work against size, as it was counted. */
function Curve({ points }: { points: [number, number][] }) {
  const [w, h] = [150, 84];
  const mx = Math.max(...points.map((p) => p[0])), my = Math.max(...points.map((p) => p[1]));
  const at = points.map(([x, y]) => [8 + (x / mx) * (w - 18), h - 8 - (y / my) * (h - 18)]);
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} role="img" aria-label={`Steps of work: ${points.map(([n, y]) => `${y} for ${n}`).join(", ")}`}>
      <path className="axis" d={`M8 4V${h - 8}H${w - 4}`} />
      <path className="curve" d={`M${at.map((p) => p.map((v) => v.toFixed(1)).join(" ")).join("L")}`} />
      {at.map(([x, y], i) => <circle key={i} cx={x} cy={y} r="3" />)}
    </svg>
  );
}
