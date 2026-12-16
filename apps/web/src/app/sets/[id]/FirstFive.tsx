"use client";

import { useState } from "react";
import { postJson } from "@/lib/client";
import { Md } from "@/components/Md";

/** "First 5 minutes": turn a vague goal into one tiny task, with a timer. */
export function FirstFive({ setId, disabled }: { setId: string; disabled: boolean }) {
  const [goal, setGoal] = useState("");
  const [task, setTask] = useState<{ task: string; why: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [left, setLeft] = useState<number | null>(null);

  async function go() {
    setBusy(true);
    setError("");
    try {
      setTask(await postJson(`/api/sets/${setId}/first5`, { goal }));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function start() {
    let s = 300;
    setLeft(s);
    const t = setInterval(() => {
      s -= 1;
      setLeft(s);
      if (s <= 0) clearInterval(t);
    }, 1000);
  }

  return (
    <div className="card stack">
      <h3>Can&apos;t get started?</h3>
      <input placeholder="What do you need to do? e.g. revise unit 3 for Friday" value={goal} onChange={(e) => setGoal(e.target.value)} disabled={disabled} />
      <button className="primary" onClick={go} disabled={busy || disabled}>{busy && <span className="spinner" />} Give me the first 5 minutes</button>
      {disabled && <p className="small muted">Add some material first.</p>}
      {error && <p className="notice bad small">{error}</p>}
      {task && (
        <div className="notice stack">
          <Md text={task.task} />
          <p className="small muted">{task.why}</p>
          {left === null ? (
            <button onClick={start}>Start 5-minute timer</button>
          ) : (
            <strong>{left > 0 ? `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}` : "Done — keep going if you can!"}</strong>
          )}
        </div>
      )}
    </div>
  );
}
