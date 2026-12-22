import { z } from "zod";
import { addTutorMessage, getArtifact, getDb, getStudySet, tutorThread } from "@/lib/db";
import { jsonError, textStream } from "@/lib/http";
import { chatStream, type ChatMessage } from "@/lib/llm/providers";
import { retrieve } from "@/lib/rag";
import { getProviderConfig } from "@/lib/settings";
import { devMessages, reportTeach, startTeach, type TeachSession } from "@/lib/tutor/teach";

const Body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("start"), topic: z.string().trim().min(1).max(200) }),
  z.object({ action: z.literal("say"), message: z.string().trim().min(1).max(8000) }),
  z.object({ action: z.literal("report") }),
]);

/** Teach-back: start on a topic, explain it turn by turn, then see what was missing. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const db = getDb();
  if (!getStudySet(db, id)) return jsonError("Study set not found", 404);
  const body = Body.safeParse(await req.json().catch(() => null));
  if (!body.success) return jsonError("Pick a topic, then explain it.");
  if (body.data.action === "start") return Response.json(startTeach(db, id, body.data.topic));
  const cfg = getProviderConfig(db);
  if (body.data.action === "report") {
    try {
      return Response.json(await reportTeach(db, cfg, id));
    } catch (e) {
      return jsonError((e as Error).message, 500);
    }
  }
  const session = getArtifact<TeachSession>(db, id, "teach");
  if (!session) return jsonError("Pick a topic first.");
  const { message } = body.data;
  const history = tutorThread(db, id, session.thread).slice(-12) as ChatMessage[];
  const ctx = retrieve(db, id, session.topic, 5);
  addTutorMessage(db, id, session.thread, "user", message);
  return textStream(chatStream(cfg, devMessages(session.topic, ctx.text, history, message), { signal: req.signal }), (full) =>
    addTutorMessage(db, id, session.thread, "assistant", full),
  );
}
