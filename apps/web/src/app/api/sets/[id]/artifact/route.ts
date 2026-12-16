import { z } from "zod";
import { getDb, saveArtifact } from "@/lib/db";
import { jsonError } from "@/lib/http";

const Body = z.object({ kind: z.enum(["notes"]), value: z.unknown() });

/** Save the student's edits to generated material. */
export async function PUT(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const body = Body.safeParse(await req.json().catch(() => null));
  if (!body.success) return jsonError("Bad request.");
  saveArtifact(getDb(), id, body.data.kind, body.data.value);
  return Response.json({ ok: true });
}
