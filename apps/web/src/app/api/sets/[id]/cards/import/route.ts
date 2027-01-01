import { isPackage, readPackage } from "@/lib/anki/read";
import { insertCards } from "@/lib/cards";
import { getDb, getStudySet } from "@/lib/db";
import { transaction } from "@/lib/db/types";
import { refuse } from "@/lib/guard";
import { jsonError } from "@/lib/http";
import { parseCards } from "@/lib/import";
import { keepPicture } from "@/lib/occlusion";
import { pictureMark, withPictures } from "@/lib/pictures";

const MAX_BYTES = 10 * 1024 * 1024;
const MAX_PACKAGE = 300 * 1024 * 1024;

/** A whole deck, with its pictures and with what the student has learned so far. */
async function fromAnki(db: ReturnType<typeof getDb>, id: string, file: File): Promise<Response> {
  if (file.size > MAX_PACKAGE) return jsonError("That deck is larger than 300 MB. In Anki, export it without media or in parts.");
  let deck: Awaited<ReturnType<typeof readPackage>>;
  try {
    deck = await readPackage(new Uint8Array(await file.arrayBuffer()));
  } catch (e) {
    return jsonError((e as Error).message);
  }
  const { cards, pictures, over, suspended, empty, learned, unseen } = deck;
  if (!cards.length) return jsonError("There are no cards in this deck that can be shown here.");
  const kept = new Map<string, Awaited<ReturnType<typeof keepPicture>>>();
  for (const [name, p] of pictures) kept.set(name, await keepPicture(db, id, p));
  const own = (s: string) => withPictures(s, (name, words) => (kept.has(name) ? pictureMark(kept.get(name)!.id, words) : words));
  const rows = cards.map((c) => ({ ...c, front: c.occlusion ? c.front : own(c.front), back: c.occlusion ? c.back : own(c.back), occlusion: c.occlusion && { ...c.occlusion, image: kept.get(c.occlusion.image)!.id }, origin: "manual" as const, status: "active" as const }));
  const added = transaction(db, () => {
    for (const p of kept.values()) p.save();
    return insertCards(db, id, rows, new Date(), true);
  });
  return Response.json({ format: "Anki", found: cards.length, added, skipped: cards.length - added, over, pictures: kept.size, suspended, empty, learned: added ? learned : 0, unseen });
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
