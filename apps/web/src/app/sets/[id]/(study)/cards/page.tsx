import { dueCards, listCards } from "@/lib/cards";
import { getDb, listSources } from "@/lib/db";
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
  return (
    <CardsView
      setId={id}
      suggested={listCards(db, id, "suggested").map(strip)}
      active={listCards(db, id, "active").map(strip)}
      due={mixTopics(dueCards(db, id)).map(strip)}
      hasSources={listSources(db, id).length > 0}
    />
  );
}
