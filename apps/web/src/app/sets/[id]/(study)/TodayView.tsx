"use client";

import Link from "next/link";
import { FocusButton } from "@/components/FocusBar";
import { Icon } from "@/components/Icon";
import { Md } from "@/components/Md";
import { Tally } from "@/components/Tally";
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
  tutor: "The tutor talks and draws it for you, then hands you the chalk.",
  test: "Write full answers, as in the exam. They are marked against a scheme.",
  mock: "Timed, no notes, no help. It is the closest thing to the real paper.",
  debrief: "Redo every question where you lost marks, and ask the tutor about the ones that still feel shaky.",
  formulas: "Say aloud when each one applies, not just what it says.",
  notes: "Read once for the shape of the topic, then close them and recall.",
  podcast: "Two hosts talk through your material. Stop them with a question any time.",
  rest: "",
};

/** A tally mark per card, or per few cards in big decks. */
const MAX_MARKS = 30;

function why(task: PlanTask, today: SetToday): string {
  const t = today.topics.find((x) => x.topic === task.topic);
  return `${t && t.weak > 0 ? `${t.weak} of your ${t.cards} cards on it ${t.weak === 1 ? "is" : "are"} not solid yet. ` : ""}${WHY[task.kind]}`;
}

export function TodayView({ today, peek }: { today: SetToday; peek: Peek }) {
  const tasks = today.tasks.map((task) => ({ setId: today.id, date: today.date, task }));
  const { open } = useDone(tasks);
  const next = open[0];
  const rest = tasks.filter((t) => t !== next);
  const per = Math.max(1, Math.ceil(Math.max(0, ...today.topics.map((t) => t.cards)) / MAX_MARKS));

  return (
    <>
      <section className={`next ${next && peek ? "" : "solo"}`}>
        {next ? (
          <>
            <div className="next-text">
              <h2>{next.task.title}</h2>
              <p>{why(next.task, today)}</p>
              <div className="row">
                <Link className="btn primary" href={taskHref(next)}><Icon name="play" /> Start, {next.task.minutes} min</Link>
                <FocusButton task={next} />
              </div>
            </div>
            {peek && (
              <div className="peek">
                {peek.kind === "formula" ? <><Md text={`$$${peek.latex}$$`} /><small>{peek.name}</small></> : <Md className="hand" text={peek.front} />}
              </div>
            )}
          </>
        ) : (
          <div className="next-text">
            <h2>Today&rsquo;s board is clear</h2>
            <p>Everything planned for today is ticked off. Stop here, or pick anything from the menu to get ahead.</p>
          </div>
        )}
      </section>
      <div className="two">
        <section>
          <h2>What you know</h2>
          {today.topics.length === 0 ? (
            <p className="muted">Nothing to show yet. Each flashcard you keep adds a mark here, and it turns bright once you remember it.</p>
          ) : (
            <>
              <ul className="topics">
                {today.topics.slice(0, 8).map((t) => (
                  <li key={t.topic}>
                    <span>{t.topic}</span>
                    <Tally done={Math.round((t.cards - t.weak) / per)} total={Math.ceil(t.cards / per)} label={`${t.cards - t.weak} of ${t.cards} remembered`} />
                  </li>
                ))}
              </ul>
              <p className="small muted">{per === 1 ? "One mark per flashcard." : `One mark for every ${per} flashcards.`} Bright marks are the ones you remember.</p>
            </>
          )}
        </section>
        {rest.length > 0 && (
          <section>
            <h2>{next ? "Also today" : "Done today"}</h2>
            <TaskList tasks={rest} />
          </section>
        )}
      </div>
    </>
  );
}
