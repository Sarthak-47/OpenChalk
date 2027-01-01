import { dueCards, listCards } from "@/lib/cards";
import { studentNow } from "@/lib/clock";
import { getDb, listSources } from "@/lib/db";
import { duePerDay } from "@/lib/exam";
import { mixTopics } from "@/lib/mix";
import { CardsView } from "./CardsView";

export const metadata = { title: "Flashcards" };

export default async function CardsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const db = getDb();
  // Scheduler state stays on the server.
  const strip = <T extends { fsrs: unknown }>(card: T): Omit<T, "fsrs"> => {
    const c: Partial<T> = { ...card };
    delete c.fsrs;
    return c as Omit<T, "fsrs">;
  };
  const active = listCards(db, id, "active"), now = new Date().toISOString();
  const seen = active.filter((c) => c.mastery !== "unfamiliar");
  const ready = seen.filter((c) => c.due <= now).length;
  return (
    <CardsView
      setId={id}
      suggested={listCards(db, id, "suggested").map(strip)}
      active={active.map(strip)}
      due={mixTopics(dueCards(db, id)).map(strip)}
      counts={{ ready, later: Math.max(0, duePerDay(seen, await studentNow(), 0)[0] - ready), fresh: active.length - seen.length }}
      hasSources={listSources(db, id).length > 0}
    />
  );
}
