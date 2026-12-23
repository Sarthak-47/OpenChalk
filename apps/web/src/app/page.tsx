import Link from "next/link";
import { Icon } from "@/components/Icon";
import { studentNow } from "@/lib/clock";
import { getDb, listStudySets } from "@/lib/db";
import { PROVIDERS } from "@/lib/llm/providers";
import { getProviderConfig } from "@/lib/settings";
import { byUrgency, homeTasks, todayFor, type SetToday } from "@/lib/today";
import { DayBoard } from "./DayBoard";
import { DemoButton } from "./DemoButton";
import { ImportSet } from "./ImportSet";
import { NewSetForm } from "./NewSetForm";

export const dynamic = "force-dynamic";

const inDays = (n: number) => (n === 0 ? "today" : n === 1 ? "tomorrow" : `in ${n} days`);

function lead(first: SetToday, many: boolean): string {
  if (first.daysLeft === null) return "Add exam dates and the plan will pace itself to them.";
  return many ? `${first.title} comes first: its exam is ${inDays(first.daysLeft)}.` : `Your exam is ${inDays(first.daysLeft)}.`;
}

export default async function Home() {
  const db = getDb();
  const cfg = getProviderConfig(db);
  const now = await studentNow();
  const sets = byUrgency(listStudySets(db).map((s) => todayFor(db, s, now)));
  const tasks = homeTasks(sets).map(({ set, task }) => ({ setId: set.id, date: set.date, task, note: sets.length > 1 ? set.title : undefined }));

  return (
    <main className="home">
      <section className="home-day">
        <Link className="brand" href="/">OpenChalk</Link>
        {sets.length > 0 ? (
          <DayBoard
            weekday={now.toLocaleDateString("en", { weekday: "long" })}
            tasks={tasks}
            lead={lead(sets[0], sets.length > 1)}
            fiveFor={sets.find((s) => s.hasSources)?.id ?? null}
          />
        ) : (
          <>
            <h1>A clean board</h1>
            <p className="lead">
              Add a subject and your own notes, slides or past papers. OpenChalk turns them into notes, flashcards, quizzes and a tutor
              that talks while it draws. Or look around first: the demo set on DC circuits has everything ready.
            </p>
            <DemoButton primary />
          </>
        )}
      </section>
      <section className="home-sets">
        <h2>{sets.length > 0 ? "Your subjects" : "Start your first subject"}</h2>
        <ul className="subjects">
          {sets.map((s) => (
            <li key={s.id}>
              <Link href={`/sets/${s.id}`}>
                <b>{s.title}</b>
                <span>
                  {s.daysLeft === null ? "No exam date" : s.daysLeft <= 14 ? <em>Exam {inDays(s.daysLeft)}</em> : `Exam ${inDays(s.daysLeft)}`}
                  {!s.hasSources ? ", no material yet" : s.due > 0 ? `, ${s.due} card${s.due === 1 ? "" : "s"} due` : ", no cards due"}
                </span>
              </Link>
            </li>
          ))}
        </ul>
        <NewSetForm first={sets.length === 0} />
        <ImportSet />
        <div className="home-foot small">
          <span className="muted">{PROVIDERS[cfg.provider].label}, {cfg.model}</span>
          <Link href="/settings" className="btn ghost"><Icon name="gear" /> Settings</Link>
        </div>
      </section>
    </main>
  );
}
