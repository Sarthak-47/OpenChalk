import { z } from "zod";
import { deleteSource, getDb, setSourcePaper } from "@/lib/db";
import { jsonError } from "@/lib/http";

type Ctx = { params: Promise<{ srcId: string }> };

export async function DELETE(_req: Request, { params }: Ctx) {
  deleteSource(getDb(), (await params).srcId);
  return Response.json({ ok: true });
}

/** Say whether a source is a past exam paper. */
export async function PATCH(req: Request, { params }: Ctx) {
  const body = z.object({ paper: z.boolean() }).safeParse(await req.json().catch(() => null));
  if (!body.success) return jsonError("Say whether it is a past paper.");
  setSourcePaper(getDb(), (await params).srcId, body.data.paper);
  return Response.json({ ok: true });
}
