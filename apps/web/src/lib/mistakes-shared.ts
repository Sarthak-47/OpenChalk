import type { Citation } from "./rag";

/** Why an answer went wrong, in the student's own view. Each needs something else done about it. */
export const WHYS = ["gap", "mixed", "slip", "read", "doubt"] as const;
export type Why = (typeof WHYS)[number];

export const WHY: Record<Why, { label: string; many: string; advice: string }> = {
  gap: { label: "Did not know it", many: "things you had not learnt yet", advice: "More practice questions will not help much here. Go back to the topic first, then try again." },
  mixed: { label: "Mixed it up", many: "mix-ups between two ideas", advice: "Put the two side by side and say in one line how they differ. Explaining it to someone shows whether it holds." },
  slip: { label: "Slip in the working", many: "slips in the working", advice: "You know the method. Write every step on its own line, carry the units, and check the sign and the size of the answer before you move on." },
  read: { label: "Misread it", many: "misread questions", advice: "Underline what is asked and the values given before you start, and read the question once more at the end." },
  doubt: { label: "Knew it, doubted it", many: "answers you knew and talked yourself out of", advice: "Your first thought was right. Change an answer only when you can say what is wrong with it." },
};

export interface Mistake {
  uid: string;
  question: string;
  activity: string;
  at: string;
  /** What the student answered. Missing for mistakes from before this was kept. */
  given: string | null;
  expected: string | null;
  why: Why | null;
  /** How often it went wrong. */
  times: number;
  fixed: boolean;
  topic: string | null;
  citation: Citation | null;
  hasCard: boolean;
}

/** What most mistakes have in common, once enough of them are sorted to say so. */
export function pattern(mistakes: Pick<Mistake, "why">[]): { why: Why; n: number; of: number } | null {
  const sorted = mistakes.filter((m) => m.why);
  if (sorted.length < 4) return null;
  const counts = WHYS.map((why) => ({ why, n: sorted.filter((m) => m.why === why).length, of: sorted.length })).sort((a, b) => b.n - a.n);
  return counts[0].n > counts[1].n && counts[0].n / sorted.length >= 0.4 ? counts[0] : null;
}
