import type { Citation } from "./rag";

/**
 * A paper in the style of GATE: one right option, several right options, or a
 * number to type in. Only the first kind costs marks when it is wrong.
 */

interface Base {
  id: string;
  question: string;
  marks: 1 | 2;
  citation: Citation | null;
}
export type GateQuestion =
  | (Base & { type: "one" | "many"; options: string[]; answers: number[]; explanations: string[] })
  | (Base & { type: "number"; unit: string; answer: number; low: number; high: number; decimals: number; working: string });

/** What the page may know before the paper is handed in. */
export type Asked = Pick<Base, "id" | "question" | "marks"> & { type: GateQuestion["type"]; options?: string[]; unit?: string; decimals?: number };

export interface Given {
  picked?: number[];
  typed?: string;
  /** The student was not sure. */
  unsure?: boolean;
}
export type Answers = Record<string, Given>;

export interface GateView {
  generatedAt: string;
  minutes: number;
  questions: Asked[];
  /** Set once it is handed in. */
  done?: { questions: GateQuestion[]; answers: Answers; seconds: number; cardsAdded: number };
}

export const SIZES = [10, 20, 40, 65] as const;
/** The real paper has 65 questions in 180 minutes. */
export const minutesFor = (questions: number) => Math.max(5, Math.round((questions * 180) / 65 / 5) * 5);

export const KIND: Record<GateQuestion["type"], { label: string; rule: (marks: number) => string }> = {
  one: { label: "One right answer", rule: (m) => `Wrong costs ${m === 1 ? "⅓" : "⅔"} of a mark` },
  many: { label: "One or more right answers", rule: () => "All of them and no other. Nothing lost when wrong" },
  number: { label: "Type the number", rule: () => "Nothing lost when wrong" },
};

/** "1,200", "−3.5" and "2e-3" are numbers. Anything else is not. */
export function readNumber(typed: string | undefined): number | null {
  const s = (typed ?? "").trim().replace(/[−–]/g, "-").replace(/(\d),(?=\d{3}\b)/g, "$1");
  return /^[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?$/i.test(s) ? Number(s) : null;
}

export const answered = (type: GateQuestion["type"], a: Given | undefined) => (type === "number" ? readNumber(a?.typed) !== null : (a?.picked?.length ?? 0) > 0);

export type Outcome = "right" | "wrong" | "blank";

export function markOne(q: GateQuestion, a: Given | undefined): { outcome: Outcome; got: number } {
  if (!answered(q.type, a)) return { outcome: "blank", got: 0 };
  let right: boolean;
  if (q.type === "number") {
    const n = readNumber(a!.typed)!;
    right = n >= q.low && n <= q.high;
  } else {
    const picked = new Set(a!.picked);
    right = picked.size === q.answers.length && q.answers.every((i) => picked.has(i));
  }
  return { outcome: right ? "right" : "wrong", got: right ? q.marks : q.type === "one" ? -q.marks / 3 : 0 };
}

const two = (n: number) => Math.round(n * 100) / 100;
/** "2.33", "−0.67", "4". */
export const marks = (n: number) => String(two(n)).replace("-", "−");

export function totals(questions: GateQuestion[], answers: Answers) {
  const each = questions.map((q) => ({ q, unsure: Boolean(answers[q.id]?.unsure), ...markOne(q, answers[q.id]) }));
  const sum = (list: typeof each) => list.reduce((n, e) => n + e.got, 0);
  const guesses = each.filter((e) => e.unsure && e.q.type === "one" && e.outcome !== "blank");
  return {
    score: two(sum(each)),
    of: questions.reduce((n, q) => n + q.marks, 0),
    gained: two(sum(each.filter((e) => e.got > 0))),
    lost: two(-sum(each.filter((e) => e.got < 0))),
    right: each.filter((e) => e.outcome === "right").length,
    wrong: each.filter((e) => e.outcome === "wrong").length,
    blank: each.filter((e) => e.outcome === "blank").length,
    guesses: { n: guesses.length, right: guesses.filter((e) => e.outcome === "right").length, net: two(sum(guesses)) },
    /** Left empty although a wrong answer there costs nothing. */
    freeBlanks: each.filter((e) => e.outcome === "blank" && e.q.type !== "one").length,
    sureWrong: each.filter((e) => e.outcome === "wrong" && !e.unsure).length,
  };
}

/** What to do differently next time, from how the marks were won and lost. */
export function tactics(t: ReturnType<typeof totals>): string[] {
  const out: string[] = [];
  const s = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
  if (t.freeBlanks) out.push(`You left ${s(t.freeBlanks, "question", "questions")} empty where a wrong answer costs nothing. Always put something there.`);
  if (t.guesses.n >= 2 && t.guesses.net < 0) out.push(`The ${t.guesses.n} answers you were not sure of cost you ${marks(-t.guesses.net)} marks in all. A blind guess among four gains nothing on average. Answer only when you can rule out at least one option.`);
  else if (t.guesses.n >= 2) out.push(`Of the ${t.guesses.n} answers you were not sure of, ${t.guesses.right} ${t.guesses.right === 1 ? "was" : "were"} right, which made ${marks(t.guesses.net)} marks. Going on with a guess pays once you can rule out an option.`);
  if (t.sureWrong >= 2) out.push(`${t.sureWrong} answers you were sure of were wrong. Go over those first: nothing warned you about them.`);
  return out;
}
