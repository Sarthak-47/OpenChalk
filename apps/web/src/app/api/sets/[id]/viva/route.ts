import { z } from "zod";
import { getDb, getStudySet } from "@/lib/db";
import { jsonError } from "@/lib/http";
import { getProviderConfig } from "@/lib/settings";
import { againViva, answerViva, endViva, startViva, viewOf } from "@/lib/viva";

const Body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("start"), topic: z.string().trim().max(200), count: z.number().int().min(1).max(12) }),
  z.object({ action: z.literal("again") }),
  z.object({ action: z.literal("answer"), turn: z.number().int().min(0), text: z.string().trim().max(6000) }),
  z.object({ action: z.literal("end") }),
]);

/** Viva practice: start, answer question by question, then see how it went. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const db = getDb();
  if (!getStudySet(db, id)) return jsonError("Study set not found", 404);
  const body = Body.safeParse(await req.json().catch(() => null));
  if (!body.success) return jsonError("That answer is too long. Say it in a few sentences, as you would in the exam.");
  const b = body.data;
  try {
    if (b.action === "again") return Response.json(viewOf(againViva(db, id)));
    if (b.action === "end") return Response.json(viewOf(endViva(db, id)));
    const cfg = getProviderConfig(db);
    return Response.json(viewOf(b.action === "start" ? await startViva(db, cfg, id, b) : await answerViva(db, cfg, id, b.turn, b.text, req.signal)));
  } catch (e) {
    return jsonError((e as Error).message, 500);
  }
}
