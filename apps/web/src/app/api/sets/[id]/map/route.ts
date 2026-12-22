import { z } from "zod";
import { getDb } from "@/lib/db";
import { jsonError } from "@/lib/http";
import { moveQuestion } from "@/lib/papers";

const Body = z.object({ sourceId: z.string(), index: z.number().int().min(0), topic: z.string().trim().min(1).max(80) });

/** Put a past-paper question under another topic. It stays there when topics are sorted again. */
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const body = Body.safeParse(await req.json().catch(() => null));
  if (!body.success) return jsonError("Choose a question and a topic.");
  return moveQuestion(getDb(), (await params).id, body.data) ? Response.json({ ok: true }) : jsonError("Question not found", 404);
}
