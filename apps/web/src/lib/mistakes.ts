import type { DatabaseSync } from "node:sqlite";
import { insertCards, listCards } from "./cards";
import type { Mistake, Why } from "./mistakes-shared";

const same = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();

/**
 * Every question that went wrong, newest first, once each. It counts as fixed
 * when it was answered right later on, or when its flashcard was recalled
 * after a gap of days: seeing the answer a minute ago proves nothing.
 */
export function mistakesOf(db: DatabaseSync, setId: string): Mistake[] {
  const rows = db
    .prepare("SELECT uid, activity, question, correct, given, expected, why, created_at FROM attempts WHERE study_set_id = ? ORDER BY datetime(created_at), id")
    .all(setId) as { uid: string; activity: string; question: string; correct: number; given: string | null; expected: string | null; why: Why | null; created_at: string }[];
  if (!rows.some((r) => !r.correct)) return [];
  const cards = new Map(listCards(db, setId, "active").map((c) => [same(c.front), c]));
  const out = new Map<string, Mistake>();
  for (const r of rows) {
    const key = same(r.question);
    const before = out.get(key);
    if (r.correct) {
      if (before) before.fixed = true;
      continue;
    }
    const card = cards.get(key);
    // Newest first: a question missed again moves up.
    out.delete(key);
    out.set(key, {
      uid: r.uid,
      question: r.question,
      activity: r.activity,
      at: r.created_at,
      given: r.given,
      expected: r.expected ?? card?.back ?? null,
      why: r.why,
      times: (before?.times ?? 0) + 1,
      fixed: card?.mastery === "familiar" || card?.mastery === "mastered",
      topic: card?.tag && card.tag !== "missed" && card.tag !== "numerical" ? card.tag : null,
      citation: card?.citation ?? null,
      hasCard: !!card,
    });
  }
  return [...out.values()].reverse();
}

export function setWhy(db: DatabaseSync, setId: string, uid: string, why: Why | null): boolean {
  return Number(db.prepare("UPDATE attempts SET why = ? WHERE uid = ? AND study_set_id = ?").run(why, uid, setId).changes) > 0;
}

/** Written tests and mock papers make no cards by themselves. */
export function cardFor(db: DatabaseSync, setId: string, uid: string): boolean {
  const m = mistakesOf(db, setId).find((x) => x.uid === uid);
  if (!m?.expected) return false;
  return insertCards(db, setId, [{ kind: "basic", front: m.question, back: m.expected, tag: m.topic ?? "missed", citation: m.citation, origin: "mistake", status: "active" }]) > 0;
}
