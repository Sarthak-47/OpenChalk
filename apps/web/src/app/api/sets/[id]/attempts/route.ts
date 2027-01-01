import { z } from "zod";
import { insertCards } from "@/lib/cards";
import { getDb, recordAttempt } from "@/lib/db";
import { jsonError } from "@/lib/http";

const Body = z.object({
  activity: z.enum(["quiz", "blank", "test", "solve", "tutor", "podcast"]),
  question: z.string().max(4000),
  correct: z.boolean(),
  confidence: z.number().int().min(1).max(5).nullable().optional(),
  score: z.number().min(0).max(1).nullable().optional(),
  given: z.string().max(12_000).optional(),
  /** A missed question becomes a review card automatically. */
  mistake: z.object({ front: z.string(), back: z.string(), tag: z.string().optional() }).optional(),
});

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const body = Body.safeParse(await req.json().catch(() => null));
  if (!body.success) return jsonError("Bad attempt.");
  const db = getDb();
  const a = body.data;
  // Recalling something seconds after hearing it is not a sign of having learnt it,
  // so podcast pauses make cards but stay out of the progress figures.
  if (a.activity !== "podcast") recordAttempt(db, { setId: id, activity: a.activity, question: a.question, correct: a.correct, confidence: a.confidence, score: a.score, given: a.given, expected: a.mistake?.back });
  let cardAdded = 0;
  if (!a.correct && a.mistake) {
    cardAdded = insertCards(db, id, [{ kind: "basic", front: a.mistake.front, back: a.mistake.back, tag: a.mistake.tag ?? "missed", origin: "mistake", status: "active" }]);
  }
  return Response.json({ ok: true, cardAdded });
}
