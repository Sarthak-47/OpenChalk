import { listCards } from "@/lib/cards";
import { getDb, getStudySet, listSources } from "@/lib/db";
import { ShareView } from "./ShareView";

export const metadata = { title: "Share" };

export default async function SharePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const db = getDb();
  const cards = listCards(db, id, "active");
  return <ShareView setId={id} title={getStudySet(db, id)?.title ?? ""} sources={listSources(db, id).length} cards={cards.filter((c) => c.origin !== "mistake").length} />;
}
