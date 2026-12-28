"use client";

import Link from "next/link";
import { FocusButton } from "@/components/FocusBar";
import { Icon } from "@/components/Icon";
import { Md } from "@/components/Md";
import { Meter } from "@/components/Meter";
import { taskHref, TaskList, useDone } from "@/components/TaskList";
import type { PlanTask, TaskKind } from "@/lib/exam";
import type { Peek, SetToday } from "@/lib/today";

const WHY: Record<TaskKind, string> = {
  setup: "PDFs, slides, photos of handwritten notes, a web link or a recorded lecture all work. Everything else is built from them.",
  pick: "OpenChalk suggests a few cards from your material and you keep the ones worth remembering. They show the plan what you know.",
  review: "These cards are back just before you would forget them. A few seconds each.",
  new: "Meet a few new cards now, so there is time to forget and recall them before the exam.",
  quiz: "Say how sure you are before each answer. Anything you miss becomes a flashcard.",
  solve: "Try each one yourself first, then reveal help one step at a time. Every number is checked.",
  tutor: "The tutor explains it on the board, then asks you to try.",
  test: "Write full answers, as in the exam. They are marked against a scheme.",
  mock: "Timed, no notes, no help. It is the closest thing to the real paper.",
  debrief: "Redo every question where you lost marks, and ask the tutor about the ones that still feel shaky.",
  formulas: "Say aloud when each one applies, not just what it says.",
  notes: "Read once for the shape of the topic, then close them and recall.",
  podcast: "Two hosts talk through your material. Stop them with a question any time.",
  rest: "",
};

function why(task: PlanTask, today: SetToday): string {
  const t = today.topics.find((x) => x.topic === task.topic);
  return `${t && t.weak > 0 ? `${t.weak} of your ${t.cards} cards on it ${t.weak === 1 ? "is" : "are"} not solid yet. ` : ""}${WHY[task.kind]}`;
}

export function SubjectView({ today, peek }: { today: SetToday; peek: Peek }) {
  const tasks = today.tasks.map((task) => ({ setId: today.id, date: today.date, task }));
  const { open } = useDone(tasks);
  const next = open[0];
  const rest = tasks.filter((t) => t !== next);

  const days = today.daysLeft;
  return (
    <>
      <section className={`next ${next && peek ? "" : "solo"}`}>
        <div className="next-text">
          <h2>{days === null ? (next ? "Next up" : "Done for today") : days === 0 ? "Exam today" : `Exam in ${days} day${days === 1 ? "" : "s"}`}</h2>
          {next ? (
            <>
              <p>{next.task.title}. {why(next.task, today)}</p>
              <div className="row">
                <Link className="btn go" href={taskHref(next)}><Icon name="play" /> Start, {next.task.minutes} min</Link>
                <FocusButton task={next} />
              </div>
            </>
          ) : (
            <p style={{ marginBottom: 0 }}>Everything planned for today is done. Stop here, or pick anything below to get ahead.</p>
          )}
        </div>
        {next && peek && (
          <div className="peek">
            {peek.kind === "formula" ? <><Md text={`$$${peek.latex}$$`} /><small>{peek.name}</small></> : <Md className="front" text={peek.front} />}
          </div>
        )}
      </section>
      {rest.length > 0 && (
        <section>
          <h2>{next ? "Also today" : "Done today"}</h2>
          <TaskList tasks={rest} />
        </section>
      )}
      {today.topics.length > 0 && (
        <details style={{ marginTop: 22 }}>
          <summary>What you know so far</summary>
          <ul className="topics" style={{ marginTop: 10 }}>
            {today.topics.slice(0, 8).map((t) => (
              <li key={t.topic}>
                <span>{t.topic}</span>
                <Meter done={t.cards - t.weak} total={t.cards} label={`${t.cards - t.weak} of ${t.cards} remembered`} />
              </li>
            ))}
          </ul>
          <p className="small muted">Flashcards you remember, out of those in your deck.</p>
        </details>
      )}
    </>
  );
}
