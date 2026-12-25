import { z } from "zod";
import { insertCards } from "@/lib/cards";
import { CARD_TEXT } from "@/lib/card-shared";
import { getDb, getStudySet } from "@/lib/db";
import { jsonError } from "@/lib/http";

/** Add a card the student wrote. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const db = getDb();
  if (!getStudySet(db, id)) return jsonError("Study set not found", 404);
  const body = z.object(CARD_TEXT).safeParse(await req.json().catch(() => null));
  if (!body.success) return jsonError("Write both sides of the card.");
  const { front, back, tag } = body.data;
  if (!insertCards(db, id, [{ kind: "basic", front, back, tag: tag || undefined, origin: "manual", status: "active" }])) return jsonError("You already have a card with this front.", 409);
  return Response.json({ added: 1 });
}
