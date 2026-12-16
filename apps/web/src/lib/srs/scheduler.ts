import { createEmptyCard, fsrs, generatorParameters, Rating, State, type Card, type Grade } from "ts-fsrs";

/**
 * Spaced repetition with FSRS (the scheduler modern Anki uses).
 * Default target: 90% recall, adjustable per user.
 */

export type Mastery = "unfamiliar" | "learning" | "familiar" | "mastered";

export const DEFAULT_RETENTION = 0.9;

export function makeScheduler(retention = DEFAULT_RETENTION) {
  return fsrs(generatorParameters({ request_retention: retention, enable_fuzz: true }));
}

export function newCard(now: Date = new Date()): Card {
  return createEmptyCard(now);
}

export const GRADES = {
  again: Rating.Again,
  hard: Rating.Hard,
  good: Rating.Good,
  easy: Rating.Easy,
} as const satisfies Record<string, Grade>;

export function review(card: Card, grade: keyof typeof GRADES, now: Date = new Date(), retention = DEFAULT_RETENTION) {
  return makeScheduler(retention).next(card, now, GRADES[grade]);
}

/**
 * Studley-style mastery label, derived from FSRS state.
 * "Mastered" requires a stable memory (stability >= 21 days), so a card
 * only counts as learned after spaced, delayed recall — never after one view.
 */
export function masteryOf(card: Card): Mastery {
  if (card.state === State.New) return "unfamiliar";
  if (card.state === State.Learning || card.state === State.Relearning) return "learning";
  return card.stability >= 21 ? "mastered" : "familiar";
}
