"use client";

import { useEffect, useState } from "react";
import { postJson } from "@/lib/client";
import { Md } from "@/components/Md";

/** "First 5 minutes": turn a vague goal into one tiny task, with a timer. */
export function FirstFive({ setId }: { setId: string }) {
  const [goal, setGoal] = useState("");
  const [task, setTask] = useState<{ task: string; why: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [left, setLeft] = useState<number | null>(null);
  const running = left !== null && left > 0;

  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => setLeft((s) => (s === null ? s : s - 1)), 1000);
    return () => clearInterval(t);
  }, [running]);

  async function go() {
    setBusy(true);
    setError("");
    setLeft(null);
    try {
      setTask(await postJson(`/api/sets/${setId}/first5`, { goal }));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card stack">
      <form onSubmit={(e) => { e.preventDefault(); void go(); }}>
        <label htmlFor="five">What do you need to do?</label>
        <div className="row">
          <input id="five" className="grow" placeholder="e.g. revise unit 3 for Friday" value={goal} onChange={(e) => setGoal(e.target.value)} autoFocus />
          <button className="primary" disabled={busy}>{busy && <span className="spinner" />} Give me the first 5 minutes</button>
        </div>
      </form>
      {error && <p className="notice bad small">{error}</p>}
      {task && (
        <div className="stack tight">
          <Md text={task.task} />
          <p className="small muted">{task.why}</p>
          {left === null ? (
            <button onClick={() => setLeft(300)}>Start the 5-minute timer</button>
          ) : (
            <p className="score nums">{left > 0 ? `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}` : "Done. Keep going if you can!"}</p>
          )}
        </div>
      )}
    </div>
  );
}
