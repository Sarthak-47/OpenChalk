import { z } from "zod";
import { correctChunk, deleteSource, getDb, setSourcePaper, sourceChunks } from "@/lib/db";
import { jsonError } from "@/lib/http";

type Ctx = { params: Promise<{ srcId: string }> };

export async function DELETE(_req: Request, { params }: Ctx) {
  deleteSource(getDb(), (await params).srcId);
  return Response.json({ ok: true });
}

/** What OpenChalk read in this source. */
export async function GET(_req: Request, { params }: Ctx) {
  return Response.json({ passages: sourceChunks(getDb(), (await params).srcId).map(({ id, locator, text }) => ({ id, locator, text })) });
}

/** Say whether a source is a past exam paper, or correct a passage of it. */
export async function PATCH(req: Request, { params }: Ctx) {
  const body = z.union([z.object({ paper: z.boolean() }), z.object({ passage: z.string().max(100), text: z.string().trim().min(1).max(20_000) })]).safeParse(await req.json().catch(() => null));
  if (!body.success) return jsonError("Say whether it is a past paper, or give the corrected passage.");
  const { srcId } = await params;
  const db = getDb();
  if ("paper" in body.data) setSourcePaper(db, srcId, body.data.paper);
  else {
    const { passage, text } = body.data;
    if (!sourceChunks(db, srcId).some((c) => c.id === passage)) return jsonError("Passage not found", 404);
    correctChunk(db, passage, text);
  }
  return Response.json({ ok: true });
}
