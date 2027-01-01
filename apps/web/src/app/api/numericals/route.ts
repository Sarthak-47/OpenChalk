import { z } from "zod";
import { getDb } from "@/lib/db";
import { drillById } from "@/lib/drills";
import { addTry, standing, triesOf } from "@/lib/drills/tries";
import { jsonError } from "@/lib/http";

const Body = z.object({
  drill: z.string().max(80).refine((id) => !!drillById(id)),
  level: z.union([z.literal(1), z.literal(2), z.literal(3)]),
  number: z.number().int().min(1).max(1e9),
  correct: z.boolean(),
  helped: z.boolean(),
});

/** Keeps how one question went. */
export async function POST(req: Request) {
  const body = Body.safeParse(await req.json().catch(() => null));
  if (!body.success) return jsonError("This answer could not be saved.");
  const { correct, helped, ...t } = body.data;
  try {
    const db = getDb();
    addTry(db, { ...t, correct: Number(correct), helped: Number(helped) });
    return Response.json(standing(triesOf(db, t.drill)));
  } catch (e) {
    return jsonError((e as Error).message, 500);
  }
}
