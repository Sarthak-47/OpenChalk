import { markLogic } from "./logic";
import { Luck, type Ask, type Drill, type Level, type Made, type Verdict } from "./types";

/** "1,200", "2/3", "1.5e3", "−4" and "12 ms" are numbers. */
export function numberIn(typed: string): number | null {
  const s = typed.trim().replace(/[−–]/g, "-").replace(/(\d),(?=\d{3}(?!\d))/g, "$1");
  const m = /^([-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?)\s*(?:\/\s*((?:\d+\.?\d*|\.\d+)))?\s*[a-zµμΩω%/ ]*$/i.exec(s);
  if (!m) return null;
  const n = Number(m[1]) / (m[2] === undefined ? 1 : Number(m[2]));
  return Number.isFinite(n) ? n : null;
}

const plain = (s: string, compare?: "loose" | "set" | "pairs" | "list") => {
  if (compare === "list") return (s.replace(/[−–]/g, "-").match(/-?\d+/g) ?? []).join(",");
  const t = s.toUpperCase().replace(compare ? /[^A-Z0-9]/g : /\s+/g, "");
  if (compare === "pairs") return (t.match(/../g) ?? []).map((p) => [...p].sort().join("")).join(" ") + (t.length % 2 ? "?" : "");
  return compare === "set" ? [...new Set(t)].sort().join("") : t;
};

/** Rounded to the places asked for, or better. Cutting off instead of rounding is let through too. */
function near(typed: number, answer: number, decimals = 0): boolean {
  return Math.abs(typed - answer) <= (decimals ? 1.001 * 10 ** -decimals : 1e-9);
}

export function mark(ask: Ask, typed: string): Verdict {
  if (!typed.trim()) return { state: "unreadable", why: "No answer yet." };
  if (ask.kind === "number") {
    const n = numberIn(typed);
    if (n === null) return { state: "unreadable", why: "Type a number." };
    if (near(n, ask.answer, ask.decimals)) return { state: "right" };
    return { state: "wrong", why: ask.slips?.find(([v]) => near(n, v, ask.decimals))?.[1] };
  }
  if (ask.kind === "logic") return markLogic(ask, typed);
  const how = ask.kind === "text" ? ask.compare : undefined;
  const same = (a: string) => plain(a, how) === plain(typed, how);
  return same(ask.answer) || (ask.kind === "text" && ask.also?.some(same)) ? { state: "right" } : { state: "wrong", why: ask.slips?.find(([v]) => same(v))?.[1] };
}

/** The right answer as the page shows it. */
export const shown = (ask: Ask) => (ask.kind === "number" ? `${Number(ask.answer.toFixed(ask.decimals ?? 0)).toLocaleString("en-US", { maximumFractionDigits: 6 })}${ask.unit ? ` ${ask.unit}` : ""}` : ask.answer);

/** In a formula, TeX puts a gap after a comma. Not in "1,024". */
const commas = (s: string) => s.replace(/\$\$[^$]+\$\$|\$[^$\n]+\$/g, (m) => m.replace(/(\d),(?=\d{3}(?!\d))/g, "$1{,}"));

/** "3 + -2" as "3 - 2", and "4 \\cdot -2" as "4 \\cdot (-2)". */
const tidy = (s: string) => commas(s).replace(/\+ -(?=\d)/g, "- ").replace(/\\cdot -(\d+(?:\.\d+)?)/g, "\\cdot (-$1)");

/** The question with this number. The same number always gives the same question. */
export function question(drill: Drill, level: Level, number: number): Made {
  const luck = new Luck(Math.imul(number, 7919) + level * 104729);
  for (let tries = 0; tries < 500; tries++) {
    const made = drill.make(luck, level);
    if (!made) continue;
    // A slip that leads to the right answer is none.
    for (const a of made.asks) if (a.slips) a.slips = (a.slips as [never, string][]).filter(([v]) => mark({ ...a, slips: [] } as Ask, String(v)).state !== "right");
    return { ...made, question: tidy(made.question), steps: made.steps.map((s) => ({ ...s, explain: tidy(s.explain) })) };
  }
  throw new Error(`No question could be made for ${drill.id}.`);
}
