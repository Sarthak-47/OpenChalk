import { listCards } from "@/lib/cards";
import { getArtifact, getDb, listSources, tutorThread } from "@/lib/db";
import { topicStats } from "@/lib/exam";
import { engineHealth } from "@/lib/math/engine";
import type { TeachSession } from "@/lib/tutor/teach";
import { TeachView } from "./TeachView";

export const metadata = { title: "Teach it back" };

export default async function TeachPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ topic?: string }> }) {
  const { id } = await params;
  const { topic } = await searchParams;
  const db = getDb();
  const session = getArtifact<TeachSession>(db, id, "teach");
  return (
    <TeachView
      setId={id}
      topics={topicStats(listCards(db, id, "active")).map((t) => t.topic).filter((t) => t !== "General" && t !== "missed").slice(0, 5)}
      initialTopic={typeof topic === "string" ? topic : ""}
      initial={session && typeof topic !== "string" ? { ...session, messages: tutorThread(db, id, session.thread) } : null}
      hasSources={listSources(db, id).length > 0}
      stt={(await engineHealth()).stt}
    />
  );
}
