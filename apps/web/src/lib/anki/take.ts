import type { DatabaseSync } from "node:sqlite";
import { insertCards } from "../cards";
import { createStudySet, deleteStudySet } from "../db";
import { transaction } from "../db/types";
import { keepPicture } from "../occlusion";
import { pictureMark, withPictures } from "../pictures";
import type { FromAnki } from "./types";

export const MAX_PACKAGE = 300 * 1024 * 1024;
export const TOO_LARGE = "That deck is larger than 300 MB. In Anki, export it without media or in parts.";

/** Put a deck that was read into a subject: everything, or nothing. */
export async function takeDeck(db: DatabaseSync, setId: string, { cards, pictures, over, suspended, empty, learned, unseen }: FromAnki) {
  if (!cards.length) throw new Error("There are no cards in this deck that can be shown here.");
  const kept = new Map<string, Awaited<ReturnType<typeof keepPicture>>>();
  for (const [name, p] of pictures) kept.set(name, await keepPicture(db, setId, p));
  const own = (s: string) => withPictures(s, (name, words) => (kept.has(name) ? pictureMark(kept.get(name)!.id, words) : words));
  const rows = cards.map((c) => ({
    ...c,
    front: c.occlusion ? c.front : own(c.front),
    back: c.occlusion ? c.back : own(c.back),
    occlusion: c.occlusion && { ...c.occlusion, image: kept.get(c.occlusion.image)!.id },
    origin: "manual" as const,
    status: "active" as const,
  }));
  const added = transaction(db, () => {
    for (const p of kept.values()) p.save();
    return insertCards(db, setId, rows, new Date(), true);
  });
  return { format: "Anki", found: cards.length, added, skipped: cards.length - added, over, pictures: kept.size, suspended, empty, learned: added ? learned : 0, unseen };
}

/** A subject of its own for a deck, for someone who starts with what they have in Anki. */
export async function subjectFromDeck(db: DatabaseSync, deck: FromAnki): Promise<string> {
  const { id } = createStudySet(db, deck.name, null);
  try {
    await takeDeck(db, id, deck);
    return id;
  } catch (e) {
    deleteStudySet(db, id);
    throw e;
  }
}
