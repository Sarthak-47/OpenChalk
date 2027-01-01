/**
 * Numericals: exam questions that are made, worked out and marked by code. No
 * model takes part, so there is always another one and its answer is right.
 */

export type Level = 1 | 2 | 3;
export const LEVELS = ["Warm-up", "Exam", "Hard"] as const;

/** Numbers that look random and are the same again for the same start. */
export class Luck {
  constructor(private s: number) {}
  next(): number {
    this.s = (this.s + 0x6d2b79f5) | 0;
    let t = Math.imul(this.s ^ (this.s >>> 15), 1 | this.s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  /** Whole, both ends included. */
  int(from: number, to: number): number {
    return from + Math.floor(this.next() * (to - from + 1));
  }
  pick<T>(list: readonly T[]): T {
    return list[this.int(0, list.length - 1)];
  }
  shuffle<T>(list: readonly T[]): T[] {
    const out = [...list];
    for (let i = out.length - 1; i > 0; i--) {
      const j = this.int(0, i);
      [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
  }
  /** Some of them, in their order. */
  some<T>(list: readonly T[], n: number): T[] {
    const at = new Set(this.shuffle(list.map((_, i) => i)).slice(0, n));
    return list.filter((_, i) => at.has(i));
  }
  /** Different whole numbers, in no order. */
  different(n: number, from: number, to: number): number[] {
    const out = new Set<number>();
    while (out.size < n) out.add(this.int(from, to));
    return [...out];
  }
}

/** A wrong answer that has a reason, and the reason. */
type Slip<T> = [answer: T, why: string];
export type Ask = { label: string } & (
  | { kind: "number"; answer: number; decimals?: number; unit?: string; slips?: Slip<number>[] }
  /** `loose`: only letters and digits count. `set`: nor does their order. `pairs`: BA is AB. `list`: numbers, however they are separated. */
  | { kind: "text"; answer: string; form: string; compare?: "loose" | "set" | "pairs" | "list"; /** Just as right. */ also?: string[]; slips?: Slip<string>[] }
  /** A formula in `names` that is 1 where `ones` says and has no more letters than the shortest. `any` may be either. */
  | { kind: "logic"; answer: string; names: string; ones: number[]; any: number[]; letters: number; slips?: undefined }
  | { kind: "choice"; answer: string; options: string[]; slips?: Slip<string>[] }
);

export interface Verdict {
  state: "right" | "wrong" | "unreadable";
  why?: string;
}

export type Figure =
  | { kind: "timeline"; bars: { who: string; from: number; to: number }[] }
  | { kind: "path"; stops: number[]; max: number }
  | { kind: "graph"; nodes: string[]; edges: [string, string, number][]; directed?: boolean; strong?: [string, string][] };

export interface Step {
  title: string;
  explain: string;
  figure?: Figure;
}

export interface Made {
  question: string;
  figure?: Figure;
  asks: Ask[];
  /** What to remember, which is also the hint. */
  idea: string;
  steps: Step[];
}

export interface Drill {
  id: string;
  course: string;
  title: string;
  about: string;
  /** Null when this draw makes a poor question: then the next one is taken. */
  make(luck: Luck, level: Level): Made | null;
}

/* ---------- writing ---------- */

export const table = (head: string[], rows: (string | number)[][]) => [`| ${head.join(" | ")} |`, `|${head.map(() => "---").join("|")}|`, ...rows.map((r) => `| ${r.join(" | ")} |`)].join("\n");
export const round = (x: number, d = 2) => Number(x.toFixed(d));
export const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
export const mean = (xs: number[]) => sum(xs) / xs.length;
export const list = (xs: string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}`);
export const group = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 6 });
