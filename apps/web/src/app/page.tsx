import Link from "next/link";
import { Brand } from "@/components/Brand";
import { Icon } from "@/components/Icon";
import { WEBSITE } from "@/lib/edition";
import { studentNow } from "@/lib/clock";
import { getDb, listStudySets } from "@/lib/db";
import { listOllamaModels, PROVIDERS, type ProviderConfig } from "@/lib/llm/providers";
import { getProviderConfig } from "@/lib/settings";
import { byUrgency, homeTasks, todayFor, weekAhead, type SetToday } from "@/lib/today";
import { DayBoard } from "./DayBoard";
import { WeekAhead } from "./WeekAhead";
import { ImportSet } from "./ImportSet";
import { CopyReminder } from "@/components/KeepSafe";
import { RestoreBackup } from "@/components/RestoreBackup";
import { NewSetForm } from "./NewSetForm";

export const dynamic = "force-dynamic";

const inDays = (n: number) => (n === 0 ? "today" : n === 1 ? "tomorrow" : `in ${n} days`);

function lead(first: SetToday, many: boolean): string {
  if (first.daysLeft === null) return "Add exam dates and the plan will pace itself to them.";
  return many ? `${first.title} comes first: its exam is ${inDays(first.daysLeft)}.` : `Your exam is ${inDays(first.daysLeft)}.`;
}

/** What is missing before the AI can answer, or null when it looks ready. */
async function modelProblem(cfg: ProviderConfig): Promise<string | null> {
  if (WEBSITE && !cfg.apiKey) return "No AI is connected yet. Cards, reviews and imports work without one.";
  if (cfg.provider !== "ollama") return PROVIDERS[cfg.provider].needsKey && !cfg.apiKey ? `${PROVIDERS[cfg.provider].label} needs your key.` : null;
  // Ollama answers this in a few milliseconds, except while it starts. The page does not wait for that.
  const models = await listOllamaModels(cfg.baseUrl, 700).catch((e: Error) => e.name);
  if (typeof models === "string") return models === "TimeoutError" ? "Ollama is still starting, or busy." : "The AI is not ready: it needs Ollama, a free program that runs it on this computer. If you have it, open it.";
  return models.some((m) => m === cfg.model || m === `${cfg.model}:latest`) ? null : `Ollama does not have ${cfg.model} yet.`;
}

export default async function Home() {
  const db = getDb();
  const cfg = getProviderConfig(db);
  const [now, problem] = await Promise.all([studentNow(), modelProblem(cfg)]);
  const sets = byUrgency(listStudySets(db).map((s) => todayFor(db, s, now)));
  const tasks = homeTasks(sets).map(({ set, task }) => ({ setId: set.id, date: set.date, task, note: sets.length > 1 ? set.title : undefined }));

  return (
    <main className="home">
      <section className="home-day">
        <Brand />
        {sets.length > 0 ? (
          <DayBoard
            weekday={now.toLocaleDateString("en", { weekday: "long" })}
            tasks={tasks}
            lead={lead(sets[0], sets.length > 1)}
            fiveFor={sets.find((s) => s.hasSources)?.id ?? null}
          />
        ) : (
          <>
            <h1>Start with one subject</h1>
            <p className="lead">
              Add your lecture notes, slides and past papers. OpenChalk turns them into cited notes, flashcards, solved problems, mock
              papers and a tutor that works through it with you on a board.
            </p>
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
                <span className={`when ${s.daysLeft !== null && s.daysLeft <= 7 ? "soon" : ""}`}>{s.daysLeft === null ? "No exam date" : `Exam ${inDays(s.daysLeft)}`}</span>
                <span>
                  {s.subject && `${s.subject}, `}
                  {!s.hasSources ? "no material yet" : s.due > 0 ? `${s.due} card${s.due === 1 ? "" : "s"} due` : "no cards due"}
                </span>
              </Link>
            </li>
          ))}
        </ul>
        {problem && (
          <p className="notice warn small">
            {problem} Making notes and quizzes, and the tutor, need a model. <Link href="/settings">Set one up</Link>
          </p>
        )}
        <CopyReminder />
        <NewSetForm first={sets.length === 0} />
        <ImportSet />
        {sets.length === 0 && <RestoreBackup label="Bring your work back" />}
        <WeekAhead days={weekAhead(sets)} />
        <div className="home-foot small">
          <span className="muted">{WEBSITE && problem ? "" : `${PROVIDERS[cfg.provider].label}, ${cfg.model}`}</span>
          <Link href="/settings" className="btn ghost"><Icon name="gear" /> Settings</Link>
        </div>
      </section>
    </main>
  );
}
