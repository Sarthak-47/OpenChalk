"use client";

import Link from "next/link";
import { useState } from "react";
import { FirstFive } from "@/components/FirstFive";
import { FocusButton } from "@/components/FocusBar";
import { Icon } from "@/components/Icon";
import { taskHref, TaskList, useDone, type DayTask } from "@/components/TaskList";

/** The home page's list for the day, across every subject. */
export function DayBoard({ weekday, tasks, lead, fiveFor }: { weekday: string; tasks: DayTask[]; lead: string; fiveFor: string | null }) {
  const { open, minutesLeft } = useDone(tasks);
  const [five, setFive] = useState(false);
  const next = open[0];
  const subjects = new Set(open.map((t) => t.setId)).size;
  return (
    <>
      <h1>{weekday}&rsquo;s plan</h1>
      <p className="lead">
        {next
          ? `${minutesLeft} minute${minutesLeft === 1 ? "" : "s"} left${subjects > 1 ? `, across ${subjects} subjects` : ""}. ${lead}`
          : "Everything planned for today is done. Stop here, or get ahead in any subject."}
      </p>
      <TaskList tasks={tasks} />
      <div className="actions">
        {next && <Link className="btn primary" href={taskHref(next)}><Icon name="play" /> Start the next one</Link>}
        {next && <FocusButton task={next} />}
        {fiveFor && <button aria-expanded={five} onClick={() => setFive(!five)}>I only have 5 minutes</button>}
      </div>
      {five && fiveFor && <div style={{ marginTop: 22 }}><FirstFive setId={fiveFor} /></div>}
    </>
  );
}
