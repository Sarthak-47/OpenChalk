import Link from "next/link";
import { Icon } from "@/components/Icon";
import { CopyReminder } from "@/components/KeepSafe";
import { RestoreBackup } from "@/components/RestoreBackup";
import { TopBar } from "@/components/TopBar";
import { studentNow } from "@/lib/clock";
import { getDb, listStudySets } from "@/lib/db";
import { WEBSITE } from "@/lib/edition";
import { listOllamaModels, PROVIDERS, type ProviderConfig } from "@/lib/llm/providers";
import { engineHealth } from "@/lib/math/engine";
import { getProviderConfig } from "@/lib/settings";
import { byUrgency, homeTasks, todayFor, weekAhead, type SetToday } from "@/lib/today";
import { DayBoard } from "./DayBoard";
import { ImportSet } from "./ImportSet";
import { ModelSetup } from "./ModelSetup";
import { NewSetForm } from "./NewSetForm";
import { StartChat } from "./StartChat";
import { WeekAhead } from "./WeekAhead";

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
  const [now, problem, engine] = await Promise.all([studentNow(), modelProblem(cfg), engineHealth()]);
  const sets = byUrgency(listStudySets(db).map((s) => todayFor(db, s, now)));
  const setup = problem && <ModelSetup problem={problem} local={!WEBSITE && cfg.provider === "ollama"} />;

  if (sets.length === 0)
    return (
      <>
        <TopBar title="OpenChalk" heading={false} />
        <main className="start" id="main" tabIndex={-1}>
          <h1>Start with one subject</h1>
          <p className="lead">
            Add your lecture notes, slides and past papers. OpenChalk explains them on a board, goes through your slides with you, marks your
            working line by line, and turns it all into notes, flashcards and mock papers.
          </p>
          <div className="first">
            <NewSetForm first />
            {setup}
            <div className="row"><ImportSet /><RestoreBackup label="Bring your work back" /></div>
          </div>
        </main>
      </>
    );

  const tasks = homeTasks(sets).map(({ set, task }) => ({ setId: set.id, date: set.date, task, note: sets.length > 1 ? set.title : undefined }));
  return (
    <>
      <TopBar title="New chat" heading={false} />
      <main className="start" id="main" tabIndex={-1}>
        <h1>What are you stuck on?</h1>
        <StartChat subjects={sets.map(({ id, title }) => ({ id, title }))} stt={engine.stt} hint="Ask anything, or add a photo of the problem" />
        {setup && <div style={{ marginTop: 20 }}>{setup}</div>}
        <CopyReminder />
        <DayBoard tasks={tasks} lead={lead(sets[0], sets.length > 1)} fiveFor={sets.find((s) => s.hasSources)?.id ?? null} />
        <WeekAhead days={weekAhead(sets)} />
        <div className="set-up">
          <NewSetForm first={false} />
          <ImportSet />
        </div>
        <p className="small muted" style={{ marginTop: 28 }}>{WEBSITE && problem ? "" : `Answers come from ${PROVIDERS[cfg.provider].label}, ${cfg.model}. `}<Link href="/settings"><Icon name="gear" /> Settings</Link></p>
      </main>
    </>
  );
}
