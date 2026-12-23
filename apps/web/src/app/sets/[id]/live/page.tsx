import { notFound } from "next/navigation";
import { listCards } from "@/lib/cards";
import { getDb, getStudySet, listSources } from "@/lib/db";
import { topicStats } from "@/lib/exam";
import { engineHealth } from "@/lib/math/engine";
import { LiveTutor } from "./LiveTutor";

export const dynamic = "force-dynamic";

export const metadata = { title: "Live tutor" };

export default async function LivePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ topic?: string }> }) {
  const { id } = await params;
  const { topic } = await searchParams;
  const db = getDb();
  const set = getStudySet(db, id);
  if (!set) notFound();
  const engine = await engineHealth();
  const topics = topicStats(listCards(db, id)).map((t) => t.topic).filter((t) => t !== "General");
  return (
    <LiveTutor
      setId={id}
      title={set.title}
      topics={topics.slice(0, 4)}
      initialTopic={typeof topic === "string" ? topic : ""}
      hasSources={listSources(db, id).length > 0}
      engine={{ stt: engine.stt, tts: engine.tts }}
    />
  );
}
