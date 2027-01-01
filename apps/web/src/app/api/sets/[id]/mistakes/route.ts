import { z } from "zod";
import { getDb } from "@/lib/db";
import { jsonError } from "@/lib/http";
import { cardFor, setWhy } from "@/lib/mistakes";
import { WHYS } from "@/lib/mistakes-shared";

const Body = z.union([z.object({ uid: z.string().max(80), why: z.enum(WHYS).nullable() }), z.object({ uid: z.string().max(80), card: z.literal(true) })]);

/** Says why a mistake happened, or makes a flashcard of it. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const body = Body.safeParse(await req.json().catch(() => null));
  if (!body.success) return jsonError("Bad request.");
  const b = body.data;
  const ok = "card" in b ? cardFor(getDb(), id, b.uid) : setWhy(getDb(), id, b.uid, b.why);
  return ok ? Response.json({ ok }) : jsonError("This mistake is not here any more. Reload the page.", 404);
}
