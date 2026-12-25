import { z } from "zod";
import { CARD_TEXT } from "@/lib/card-shared";
import { editCard, getCard, reviewCard, setCardStatus } from "@/lib/cards";
import { getDb } from "@/lib/db";
import { jsonError } from "@/lib/http";

type Ctx = { params: Promise<{ cardId: string }> };

const Body = z.union([
  z.object({ status: z.enum(["active", "rejected", "suggested"]) }),
  z.object({ grade: z.enum(["again", "hard", "good", "easy"]) }),
  z.object(CARD_TEXT),
]);

/** Accept or reject a suggested card, correct one, or record a review grade. */
export async function POST(req: Request, { params }: Ctx) {
  const { cardId } = await params;
  const db = getDb();
  if (!getCard(db, cardId)) return jsonError("Card not found", 404);
  const body = Body.safeParse(await req.json().catch(() => null));
  if (!body.success) return jsonError("Write both sides of the card.");
  if ("status" in body.data) {
    setCardStatus(db, cardId, body.data.status);
    return Response.json(getCard(db, cardId));
  }
  if ("front" in body.data) {
    editCard(db, cardId, { ...body.data, tag: body.data.tag || null });
    return Response.json(getCard(db, cardId));
  }
  return Response.json(reviewCard(db, cardId, body.data.grade));
}
