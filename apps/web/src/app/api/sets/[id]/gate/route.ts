import { z } from "zod";
import { getDb, getStudySet } from "@/lib/db";
import { handIn, sitAgain } from "@/lib/gate";
import { jsonError } from "@/lib/http";

const generatedAt = z.string().max(40);
const Body = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("handin"),
    generatedAt,
    seconds: z.number().min(0),
    answers: z.record(z.string().max(60), z.object({ picked: z.array(z.number().int().min(0).max(3)).max(4).optional(), typed: z.string().max(60).optional(), unsure: z.boolean().optional() })),
  }),
  z.object({ action: z.literal("again"), generatedAt }),
]);

/** Hands in a GATE-style paper, or clears it to sit it again. Writing one is a job of its own: see generate. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const db = getDb();
  if (!getStudySet(db, id)) return jsonError("Study set not found", 404);
  const body = Body.safeParse(await req.json().catch(() => null));
  if (!body.success) return jsonError("The answers could not be read.");
  try {
    return Response.json(body.data.action === "handin" ? handIn(db, id, body.data) : sitAgain(db, id, body.data.generatedAt));
  } catch (e) {
    return jsonError((e as Error).message, 409);
  }
}
