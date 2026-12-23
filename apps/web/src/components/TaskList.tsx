"use client";

import Link from "next/link";
import { useSyncExternalStore } from "react";
import { Icon } from "@/components/Icon";
import type { PlanTask } from "@/lib/exam";
import { subscribe, writeLocal } from "@/lib/useLocal";

export interface DayTask {
  setId: string;
  /** YYYY-MM-DD; ticks belong to a day. */
  date: string;
  task: PlanTask;
  note?: string;
}

// A task is known by its kind, one of each per day: positions shift when the plan is rebuilt.
const keyOf = (t: DayTask) => `openchalk:done:${t.setId}:${t.date}`;
const read = (key: string): string[] => JSON.parse(localStorage.getItem(key) ?? "[]");

/** Mark a task done from outside its list. */
export function tickOff({ setId, date, kind }: { setId: string; date: string; kind: string }) {
  const key = `openchalk:done:${setId}:${date}`;
  const done = read(key);
  if (!done.includes(kind)) writeLocal(key, [...done, kind]);
}

export function useDone(tasks: DayTask[]) {
  const raw = useSyncExternalStore(
    subscribe,
    () => tasks.map((t) => (read(keyOf(t)).includes(t.task.kind) ? "1" : "0")).join(""),
    () => "0".repeat(tasks.length),
  );
  const isDone = (i: number) => raw[i] === "1";
  const toggle = (i: number) => {
    const { task } = tasks[i];
    const done = read(keyOf(tasks[i]));
    writeLocal(keyOf(tasks[i]), done.includes(task.kind) ? done.filter((k) => k !== task.kind) : [...done, task.kind]);
  };
  const open = tasks.filter((t, i) => !isDone(i) && t.task.minutes > 0);
  return { isDone, toggle, open, minutesLeft: open.reduce((a, t) => a + t.task.minutes, 0) };
}

export function taskHref({ setId, task }: DayTask): string {
  const topic = ["/live", "/quiz", "/solve"].includes(task.tab) && task.topic ? `?topic=${encodeURIComponent(task.topic)}` : "";
  return `/sets/${setId}${task.tab}${topic}`;
}

export function TaskList({ tasks, checkable = true }: { tasks: DayTask[]; checkable?: boolean }) {
  const { isDone, toggle } = useDone(tasks);
  return (
    <ul className={`todo ${checkable ? "" : "plain"}`}>
      {tasks.map((t, i) => {
        const done = checkable && isDone(i);
        const { task } = t;
        return (
          <li key={`${t.setId}-${task.kind}`} className={done ? "did" : ""}>
            {checkable &&
              (task.minutes > 0 ? (
                <button className="box" role="checkbox" aria-checked={done} aria-label={`Done: ${task.title}`} onClick={() => toggle(i)}>
                  <Icon name="check" />
                </button>
              ) : <span />)}
            <div>
              {task.tab ? <Link href={taskHref(t)}>{task.title}</Link> : <b>{task.title}</b>}
              {t.note && <small>{t.note}</small>}
            </div>
            {task.minutes > 0 && <span className="mins">{task.minutes} min</span>}
          </li>
        );
      })}
    </ul>
  );
}
