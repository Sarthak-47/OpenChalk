import { isPackage, readPackage } from "@/lib/anki/read";
import { MAX_PACKAGE, takeDeck, TOO_LARGE } from "@/lib/anki/take";
import { insertCards } from "@/lib/cards";
import { getDb, getStudySet } from "@/lib/db";
import { transaction } from "@/lib/db/types";
import { refuse } from "@/lib/guard";
import { jsonError } from "@/lib/http";
import { parseCards } from "@/lib/import";

const MAX_BYTES = 10 * 1024 * 1024;

/** A whole deck, with its pictures and with what the student has learned so far. */
async function fromAnki(db: ReturnType<typeof getDb>, id: string, file: File): Promise<Response> {
  if (file.size > MAX_PACKAGE) return jsonError(TOO_LARGE);
  try {
    const deck = await readPackage(new Uint8Array(await file.arrayBuffer()));
    return Response.json(await takeDeck(db, id, deck));
  } catch (e) {
    return jsonError((e as Error).message);
  }
}

/** Import flashcards from an Anki, Quizlet, CSV or JSON export (file or pasted text). */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const refused = refuse(req);
  if (refused) return refused;
  const { id } = await params;
  const db = getDb();
  if (!getStudySet(db, id)) return jsonError("Study set not found", 404);
  const form = await req.formData().catch(() => null);
  if (!form) return jsonError("Send a file or pasted text.");
  const file = form.get("file");
  let text = String(form.get("text") ?? "");
  let name = "";
  if (file instanceof File && file.size > 0) {
    if (isPackage(file.name)) return fromAnki(db, id, file);
    if (file.size > MAX_BYTES) return jsonError("That file is larger than 10 MB.");
    text = await file.text();
    name = file.name;
  }
  if (!text.trim()) return jsonError("The file or text is empty.");
  const { cards, format, over } = parseCards(text, name);
  if (cards.length === 0) return jsonError("No cards found. Use one card per line: front, then a tab or comma, then back.");
  const rows = cards.map((c) => ({ kind: "basic" as const, front: c.front, back: c.back, tag: c.tag, origin: "manual" as const, status: "active" as const }));
  const added = transaction(db, () => insertCards(db, id, rows));
  return Response.json({ format, found: cards.length, added, skipped: cards.length - added, over });
}
