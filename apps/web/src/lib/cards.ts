import type { DatabaseSync } from "node:sqlite";
import type { Card } from "ts-fsrs";
import type { Occlusion } from "./occlusion-shared";
import type { Citation } from "./rag";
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
}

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
  fsrs: Card;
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

function reviveCard(json: string): Card {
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

export function insertCards(db: DatabaseSync, setId: string, cards: CardInput[], now = new Date()): number {
  const ins = db.prepare(
    "INSERT INTO cards (id, study_set_id, kind, front, back, steps, tag, citation, status, origin, fsrs, due, occlusion) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
  );
  const exists = db.prepare("SELECT 1 FROM cards WHERE study_set_id = ? AND lower(front) = lower(?) AND status != 'rejected'");
  let n = 0;
  for (const c of cards) {
    // Picture cards share a front: the covers tell them apart.
    if (!c.occlusion && exists.get(setId, c.front)) continue;
    const fsrs = newCard(now);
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

export function dueCards(db: DatabaseSync, setId: string, now = new Date(), limit = 50): CardRow[] {
  const rows = db
    .prepare("SELECT * FROM cards WHERE study_set_id = ? AND status = 'active' AND due <= ? ORDER BY due LIMIT ?")
    .all(setId, now.toISOString(), limit);
  return (rows as unknown as RawCard[]).map(hydrate);
}

export function setCardStatus(db: DatabaseSync, cardId: string, status: CardStatus): void {
  db.prepare("UPDATE cards SET status = ? WHERE id = ?").run(status, cardId);
}

export function getCard(db: DatabaseSync, cardId: string): CardRow | null {
  const r = db.prepare("SELECT * FROM cards WHERE id = ?").get(cardId) as unknown as RawCard | undefined;
  return r ? hydrate(r) : null;
}

export function reviewCard(db: DatabaseSync, cardId: string, grade: keyof typeof GRADES, now = new Date()): CardRow {
  const card = getCard(db, cardId);
  if (!card) throw new Error("Card not found");
  const { card: next } = review(card.fsrs, grade, now);
  db.prepare("UPDATE cards SET fsrs = ?, due = ? WHERE id = ?").run(JSON.stringify(next), next.due.toISOString(), cardId);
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

/** Text formats cannot hold pictures. */
const textOnly = (cards: CardRow[]) => cards.filter((c) => c.kind !== "occlusion");

export function toCsv(cards: CardRow[]): string {
  const lines = ["front,back,tag,source"];
  for (const c of textOnly(cards)) {
    const back = c.steps?.length ? c.steps.map((s, i) => `${i + 1}. ${s}`).join("\n") : c.back;
    const src = c.citation ? `${c.citation.source} ${c.citation.locator}` : "";
    lines.push([c.front, back, c.tag ?? "", src].map(csvCell).join(","));
  }
  return lines.join("\n") + "\n";
}

function ankiField(s: string): string {
  // Anki reads $..$ poorly; convert to its MathJax delimiters.
  return s
    .replace(/\$\$([\s\S]+?)\$\$/g, "\\[$1\\]")
    .replace(/\$([^$\n]+?)\$/g, "\\($1\\)")
    .replace(/\t/g, " ")
    .replace(/\n/g, "<br>");
}

/** Anki's plain-text import format (File → Import), with headers. */
export function toAnkiText(cards: CardRow[], deck: string): string {
  const head = ["#separator:tab", "#html:true", `#deck:${deck.replace(/[\t\n]/g, " ")}`, "#tags column:3"];
  const rows = textOnly(cards).map((c) => {
    const back = c.steps?.length ? c.steps.map((s, i) => `${i + 1}. ${s}`).join("\n") : c.back;
    const tag = (c.tag ?? "openchalk").replace(/\s+/g, "_");
    return [ankiField(c.front), ankiField(back), tag].join("\t");
  });
  return [...head, ...rows].join("\n") + "\n";
}
