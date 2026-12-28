import type { Metadata } from "next";
import { notFound } from "next/navigation";
import type { CSSProperties } from "react";
import { boardOf, getChat } from "@/lib/chats";
import { getArtifact, getDb, getStudySet, sourceChunks } from "@/lib/db";
import { engineHealth } from "@/lib/math/engine";
import { getImage } from "@/lib/occlusion";
import { fileId, getSource, loadSlides, pageTexts } from "@/lib/slides";
import type { WorkState } from "@/lib/solve-chat";
import { threadTurns } from "@/lib/tutor/turns";
import { ChatView } from "./ChatView";
import { SlideView } from "./SlideView";
import { SolveChat } from "./SolveChat";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string; thread: string }> };
const at = async (p: Params["params"]) => {
  const { id, thread } = await p;
  return { id, thread: decodeURIComponent(thread) };
};

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { id, thread } = await at(params);
  return { title: getChat(getDb(), id, thread)?.title ?? "Chat" };
}

export default async function ChatPage({ params }: Params) {
  const { id, thread } = await at(params);
  const db = getDb();
  const set = getStudySet(db, id);
  const chat = set && getChat(db, id, thread);
  if (!set || !chat) notFound();
  const { stt, tts } = await engineHealth();
  const shared = { setId: id, subject: set.title, thread, title: chat.title, initial: threadTurns(db, id, thread), engine: { stt, tts } };
  const source = chat.type === "slide" ? getSource(db, chat.source ?? "") : null;
  return (
    <div className="chat" style={{ "--slate": boardOf(db, id) } as CSSProperties}>
      {chat.type === "slide" ? (
        <SlideView
          key={thread} {...shared} page={chat.page ?? 1} slides={loadSlides(db, id, thread)}
          source={source ? { id: source.id, name: source.name, kind: source.kind, texts: pageTexts(sourceChunks(db, source.id)), file: getImage(db, fileId(source.id))?.mime ?? null } : null}
        />
      ) : chat.type === "solve" ? (
        <SolveChat key={thread} {...shared} work={getArtifact<WorkState>(db, id, `work:${thread}`) ?? { problem: chat.ask ?? chat.title, working: "" }} />
      ) : (
        <ChatView key={thread} {...shared} ask={chat.ask} />
      )}
    </div>
  );
}
