"use client";

import { usePathname } from "next/navigation";
import { useState } from "react";
import { postJson } from "@/lib/client";
import { Md } from "@/components/Md";
import { FOCUS_KEY, startFocus } from "@/lib/focus";
import { writeLocal } from "@/lib/useLocal";

/** "First 5 minutes": turn a vague goal into one tiny task, with a timer. */
export function FirstFive({ setId }: { setId: string }) {
  const [goal, setGoal] = useState("");
  const [task, setTask] = useState<{ task: string; why: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const path = usePathname();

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

  return (
    <div className="card stack">
      <form onSubmit={(e) => { e.preventDefault(); void go(); }}>
        <label htmlFor="five">What do you need to do?</label>
        <div className="row">
          <input id="five" className="grow" placeholder="e.g. revise unit 3 for Friday" value={goal} onChange={(e) => setGoal(e.target.value)} autoFocus />
          <button className="primary" disabled={busy}>{busy && <span className="spinner" />} Give me the first 5 minutes</button>
        </div>
      </form>
      {error && <p className="notice bad small" role="alert">{error}</p>}
      {task && (
        <div className="stack tight">
          <Md text={task.task} />
          <p className="small muted">{task.why}</p>
          <button onClick={() => writeLocal(FOCUS_KEY, startFocus({ title: goal.trim() || "Your first 5 minutes", href: path }, 5, Date.now()))}>Start the 5-minute timer</button>
        </div>
      )}
    </div>
  );
}
