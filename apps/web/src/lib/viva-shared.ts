import type { Citation } from "./rag";

/** What the page knows about an oral exam. The points looked for stay on the server until it is over. */

export type Said = "full" | "partly" | "no";

/** One thing the examiner said and what the student answered. */
export interface Exchange {
  ask: string;
  /** Empty when the student passed. Missing while it waits for an answer. */
  answer?: string;
}

export interface VivaResult {
  question: string;
  exchanges: Exchange[];
  points: { point: string; said: Said }[];
  /** A statement of the student's that is not true, and what is. */
  wrong: string;
  /** How a good student would have put it. */
  model: string;
  citation: Citation | null;
}

export interface VivaView {
  topic: string;
  total: number;
  /** The question now open, from 0. */
  at: number;
  /** Which of the examiner's turns this is. Sent back with the answer. */
  turn: number;
  /** Everything said so far, in order. */
  talk: Exchange[];
  /** The open question in simpler words. */
  easier?: string;
  /** The open question follows up on the last answer. */
  probing: boolean;
  /** Set once it is over. */
  results?: VivaResult[];
  cardsAdded?: number;
}

export const LENGTHS = [3, 6, 10] as const;

const WORTH: Record<Said, number> = { full: 1, partly: 0.5, no: 0 };

/** How much of a question was answered, from 0 to 1. Something wrong that stands keeps it from a full mark. */
export function markOf(r: Pick<VivaResult, "points" | "wrong">): number {
  if (!r.points.length) return 0;
  const got = r.points.reduce((n, p) => n + WORTH[p.said], 0) / r.points.length;
  return r.wrong ? Math.min(got, 0.75) : got;
}

/** Points made, for the headline. Halves count as halves. */
export function tally(results: VivaResult[]): { got: number; of: number } {
  return {
    got: results.reduce((n, r) => n + r.points.reduce((m, p) => m + WORTH[p.said], 0), 0),
    of: results.reduce((n, r) => n + r.points.length, 0),
  };
}

export const verdictOf = (mark: number): [string, "ok" | "warn" | "bad"] =>
  mark >= 0.75 ? ["Well answered", "ok"] : mark >= 0.4 ? ["Half there", "warn"] : ["Needs work", "bad"];
