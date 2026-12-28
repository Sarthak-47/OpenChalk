import { notFound } from "next/navigation";
import type { CSSProperties } from "react";
import { listCards } from "@/lib/cards";
import { boardOf, getChat } from "@/lib/chats";
import { getDb, getStudySet, listSources } from "@/lib/db";
import { topicStats } from "@/lib/exam";
import { engineHealth } from "@/lib/math/engine";
import { LiveTutor } from "./LiveTutor";

export const dynamic = "force-dynamic";

export const metadata = { title: "Live tutor" };

export default async function LivePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ topic?: string; thread?: string }> }) {
  const { id } = await params;
  const { topic, thread } = await searchParams;
  const db = getDb();
  const set = getStudySet(db, id);
  if (!set) notFound();
  const engine = await engineHealth();
  const topics = topicStats(listCards(db, id)).map((t) => t.topic).filter((t) => t !== "General");
  const chat = typeof thread === "string" ? getChat(db, id, thread) : null;
  return (
    <div style={{ "--slate": boardOf(db, id) } as CSSProperties}>
    <LiveTutor
      chat={chat ? { thread: chat.thread, title: chat.title } : undefined}
      setId={id}
      title={set.title}
      topics={topics.slice(0, 4)}
      initialTopic={typeof topic === "string" ? topic : ""}
      hasSources={listSources(db, id).length > 0}
      engine={{ stt: engine.stt, tts: engine.tts }}
    />
    </div>
  );
}
