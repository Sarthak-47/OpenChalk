import { z } from "zod";
import { deleteChat, editChat, getChat, moveChat } from "@/lib/chats";
import { getDb, getStudySet } from "@/lib/db";
import { jsonError } from "@/lib/http";

type Ctx = { params: Promise<{ id: string; thread: string }> };
const at = async ({ params }: Ctx) => {
  const { id, thread } = await params;
  return { id, thread: decodeURIComponent(thread) };
};

const Body = z.object({ title: z.string().trim().min(1).max(200), pinned: z.boolean(), page: z.number().int().min(1), moveTo: z.string().max(100) }).partial();

/** Rename, pin, or move a chat to another subject. */
export async function PATCH(req: Request, ctx: Ctx) {
  const { id, thread } = await at(ctx);
  const body = Body.safeParse(await req.json().catch(() => null));
  if (!body.success) return jsonError("Give the chat a name.");
  const db = getDb();
  const chat = getChat(db, id, thread);
  if (!chat) return jsonError("This chat is not here any more.", 404);
  const { moveTo, ...change } = body.data;
  if (!moveTo) return Response.json(editChat(db, id, thread, change));
  if (!getStudySet(db, moveTo)) return jsonError("Subject not found.", 404);
  if (chat.type === "slide") return jsonError("This chat belongs to its slides, so it stays in their subject.");
  return Response.json(moveChat(db, id, thread, moveTo));
}

export async function DELETE(_req: Request, ctx: Ctx) {
  const { id, thread } = await at(ctx);
  deleteChat(getDb(), id, thread);
  return Response.json({ ok: true });
}
