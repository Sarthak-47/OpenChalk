import { listCards } from "@/lib/cards";
import { getArtifact, getDb, listSources } from "@/lib/db";
import { topicStats } from "@/lib/exam";
import { engineHealth } from "@/lib/math/engine";
import { viewOf, type Viva } from "@/lib/viva";
import { VivaRoom } from "./VivaRoom";

export const metadata = { title: "Viva practice" };

export default async function VivaPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ topic?: string }> }) {
  const { id } = await params;
  const { topic } = await searchParams;
  const db = getDb();
  const saved = getArtifact<Viva>(db, id, "viva");
  const engine = await engineHealth();
  return (
    <VivaRoom
      setId={id}
      topics={topicStats(listCards(db, id, "active")).map((t) => t.topic).filter((t) => t !== "General" && t !== "missed").slice(0, 6)}
      initialTopic={typeof topic === "string" ? topic : ""}
      initial={saved && typeof topic !== "string" ? viewOf(saved) : null}
      hasSources={listSources(db, id).length > 0}
      stt={engine.stt}
      tts={engine.tts}
    />
  );
}
