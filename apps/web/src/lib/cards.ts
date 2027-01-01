import type { DatabaseSync } from "node:sqlite";
import type { Card } from "ts-fsrs";
import type { Occlusion } from "./occlusion-shared";
import type { Citation } from "./rag";
import { withoutPictures } from "./pictures";
import { GRADES, masteryOf, newCard, review, type Mastery } from "./srs/scheduler";

/**
 * Flashcards. Generated cards start as "suggested"; the student accepts or
 * rejects each one, so the deck stays small and theirs (no card dumps).
 */

export type CardKind = "basic" | "cloze" | "derivation" | "occlusion";
export type CardStatus = "suggested" | "active" | "rejected";

export interface CardInput {
  kind: CardKind;
  front: string;
  back: string;
  steps?: string[];
  tag?: string;
  citation?: Citation | null;
  /** Picture cards only: the picture and its covers. */
  occlusion?: Occlusion | null;
  origin?: "generated" | "mistake" | "manual";
  status?: CardStatus;
  /** What was learned elsewhere. Without it a card starts new. */
  fsrs?: Card;
}

/** `base`: where a card that was learned elsewhere stood when it came. Its review log starts after that. */
export type Schedule = Card & { base?: Card };

export interface CardRow {
  id: string;
  study_set_id: string;
  kind: CardKind;
  front: string;
  back: string;
  steps: string[] | null;
  tag: string | null;
  citation: Citation | null;
  occlusion: Occlusion | null;
  status: CardStatus;
  origin: string;
  fsrs: Schedule;
  due: string;
  mastery: Mastery;
}

interface RawCard {
  id: string;
  study_set_id: string;
  kind: CardKind;
  front: string;
  back: string;
  steps: string | null;
  tag: string | null;
  citation: string | null;
  occlusion: string | null;
  status: CardStatus;
  origin: string;
  fsrs: string;
  due: string;
}

function reviveCard(json: string): Schedule {
  const c = JSON.parse(json);
  return { ...c, due: new Date(c.due), last_review: c.last_review ? new Date(c.last_review) : undefined };
}

function hydrate(r: RawCard): CardRow {
  const fsrs = reviveCard(r.fsrs);
  return {
    ...r,
    steps: r.steps ? JSON.parse(r.steps) : null,
    citation: r.citation ? JSON.parse(r.citation) : null,
    occlusion: r.occlusion ? JSON.parse(r.occlusion) : null,
    fsrs,
    mastery: masteryOf(fsrs),
  };
}

/** `exact`: two cards may ask the same thing when their answers differ, as in a deck someone already learns from. */
export function insertCards(db: DatabaseSync, setId: string, cards: CardInput[], now = new Date(), exact = false): number {
  const ins = db.prepare(
    "INSERT INTO cards (id, study_set_id, kind, front, back, steps, tag, citation, status, origin, fsrs, due, occlusion) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
  );
  // Picture cards share a front: the covers tell them apart.
  const key = (c: { front: unknown; back: unknown; occlusion?: unknown }) => (c.occlusion ? `${typeof c.occlusion === "string" ? c.occlusion : JSON.stringify(c.occlusion)}` : `${c.front}${exact ? `\n\0${c.back}` : ""}`.toLowerCase());
  const here = new Set(db.prepare("SELECT front, back, occlusion FROM cards WHERE study_set_id = ? AND status != 'rejected'").all(setId).map((r) => key(r as { front: string; back: string })));
  let n = 0;
  for (const c of cards) {
    if (here.has(key(c))) continue;
    here.add(key(c));
    const fsrs: Schedule = c.fsrs ? { ...c.fsrs, base: c.fsrs } : newCard(now);
    ins.run(
      crypto.randomUUID(),
      setId,
      c.kind,
      c.front,
      c.back,
      c.steps ? JSON.stringify(c.steps) : null,
      c.tag ?? null,
      c.citation ? JSON.stringify(c.citation) : null,
      c.status ?? "suggested",
      c.origin ?? "generated",
      JSON.stringify(fsrs),
      fsrs.due.toISOString(),
      c.occlusion ? JSON.stringify(c.occlusion) : null,
    );
    n++;
  }
  return n;
}

export function listCards(db: DatabaseSync, setId: string, status?: CardStatus): CardRow[] {
  const rows = status
    ? db.prepare("SELECT * FROM cards WHERE study_set_id = ? AND status = ? ORDER BY created_at, rowid").all(setId, status)
    : db.prepare("SELECT * FROM cards WHERE study_set_id = ? AND status != 'rejected' ORDER BY created_at, rowid").all(setId);
  return (rows as unknown as RawCard[]).map(hydrate);
}

/** New cards in one sitting: more than this and they all come back on the same days. */
const NEW_AT_ONCE = 10;

/**
 * What a sitting holds: the cards to review, longest waiting first, then a few new ones.
 * Never the other way round: new cards can wait, a card that is about to be forgotten cannot.
 */
export function dueCards(db: DatabaseSync, setId: string, now = new Date(), limit = 50): CardRow[] {
  const due = listCards(db, setId, "active").filter((c) => c.due <= now.toISOString()).sort((a, b) => a.due.localeCompare(b.due));
  const seen = due.filter((c) => c.mastery !== "unfamiliar").slice(0, limit);
  const fresh = due.filter((c) => c.mastery === "unfamiliar");
  return [...seen, ...fresh.slice(0, Math.min(NEW_AT_ONCE, limit - seen.length))];
}

export function setCardStatus(db: DatabaseSync, cardId: string, status: CardStatus): void {
  db.prepare("UPDATE cards SET status = ? WHERE id = ?").run(status, cardId);
}

/** The student's own correction. The schedule stays: it is still the same thing to remember. */
export function editCard(db: DatabaseSync, cardId: string, c: { front: string; back: string; tag: string | null }): void {
  // The steps of a derivation are shown instead of the back, so an edited back takes their place.
  db.prepare("UPDATE cards SET front = ?, back = ?, tag = ?, steps = CASE WHEN back = ? THEN steps ELSE NULL END, kind = CASE WHEN kind = 'derivation' AND back <> ? THEN 'basic' ELSE kind END WHERE id = ?").run(c.front, c.back, c.tag, c.back, c.back, cardId);
}

export function getCard(db: DatabaseSync, cardId: string): CardRow | null {
  const r = db.prepare("SELECT * FROM cards WHERE id = ?").get(cardId) as unknown as RawCard | undefined;
  return r ? hydrate(r) : null;
}

export function reviewCard(db: DatabaseSync, cardId: string, grade: keyof typeof GRADES, now = new Date()): CardRow {
  const card = getCard(db, cardId);
  if (!card) throw new Error("Card not found");
  const { card: next } = review(card.fsrs, grade, now);
  db.prepare("UPDATE cards SET fsrs = ?, due = ? WHERE id = ?").run(JSON.stringify({ ...next, base: card.fsrs.base } satisfies Schedule), next.due.toISOString(), cardId);
  db.prepare("INSERT INTO reviews (card_id, grade, reviewed_at) VALUES (?, ?, ?)").run(cardId, grade, now.toISOString());
  return getCard(db, cardId)!;
}

export function masteryCounts(db: DatabaseSync, setId: string): Record<Mastery, number> {
  const counts: Record<Mastery, number> = { unfamiliar: 0, learning: 0, familiar: 0, mastered: 0 };
  for (const c of listCards(db, setId, "active")) counts[c.mastery]++;
  return counts;
}

/* ---------- export ---------- */

function csvCell(s: string): string {
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** Text formats cannot hold pictures, nor cards that are nothing without theirs. */
const textOnly = (cards: CardRow[]) =>
  cards.filter((c) => c.kind !== "occlusion").map((c) => ({ ...c, front: withoutPictures(c.front), back: withoutPictures(c.back) })).filter((c) => c.front && (c.back || c.steps?.length));

export function toCsv(cards: CardRow[]): string {
  const lines = ["front,back,tag,source"];
  for (const c of textOnly(cards)) {
    const back = c.steps?.length ? c.steps.map((s, i) => `${i + 1}. ${s}`).join("\n") : c.back;
    const src = c.citation ? `${c.citation.source} ${c.citation.locator}` : "";
    lines.push([c.front, back, c.tag ?? "", src].map(csvCell).join(","));
  }
  return lines.join("\n") + "\n";
}
