import { z } from "zod";
import { getChat } from "@/lib/chats";
import { getDb, saveArtifact } from "@/lib/db";
import { jsonError } from "@/lib/http";
import type { WorkState } from "@/lib/solve-chat";

const Body = z.looseObject({ problem: z.string().max(12_000), working: z.string().max(12_000) });

/** Keep a problem, its solution and the student's working with the chat. */
export async function PUT(req: Request, { params }: { params: Promise<{ id: string; thread: string }> }) {
  const { id, thread: raw } = await params;
  const thread = decodeURIComponent(raw);
  const text = await req.text();
  const body = text.length < 1_000_000 ? Body.safeParse(JSON.parse(text || "null")) : null;
  if (!body?.success) return jsonError("This working is too long to keep.");
  const db = getDb();
  if (!getChat(db, id, thread)) return jsonError("This chat is not here any more.", 404);
  saveArtifact(db, id, `work:${thread}`, body.data as unknown as WorkState);
  return Response.json({ ok: true });
}
