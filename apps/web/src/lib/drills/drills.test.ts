import { expect, it } from "vitest";
import { mark, numberIn, question, shown } from "./check";
import { DRILLS } from "./index";
import type { Ask, Level, Made } from "./types";

const LEVELS: Level[] = [1, 2, 3];
const each = (n: number, see: (m: Made, where: string) => void) => {
  for (const d of DRILLS) for (const level of LEVELS) for (let i = 1; i <= n; i++) see(question(d, level, i), `${d.id} ${level}/${i}`);
};
const parts = (m: Made) => [m.question, m.idea, ...m.steps.flatMap((s) => [s.title, s.explain]), ...m.asks.flatMap((a) => [a.label, ...(a.slips ?? []).map((x) => x[1])])];

it("has drills with their own names", () => {
  expect(new Set(DRILLS.map((d) => d.id)).size).toBe(DRILLS.length);
  expect(DRILLS.length).toBeGreaterThan(35);
});

it("makes questions that are complete, and marks its own answers as right", () => {
  const bad: string[] = [];
  each(60, (m, where) => {
    for (const text of parts(m)) if (!text.trim() || /NaN|undefined|Infinity|\[object|null|--\d|\+ -|e[-+]\d\d/.test(text.replace(/`{3}[\s\S]*?`{3}/g, ""))) bad.push(`${where}: ${text.slice(0, 200)}`);
    if (!m.asks.length || !m.steps.length) bad.push(`${where}: empty`);
    for (const a of m.asks) {
      if (a.kind === "number" && !Number.isFinite(a.answer)) bad.push(`${where}: ${a.label} = ${a.answer}`);
      if (a.kind === "number" && !a.decimals && !Number.isInteger(a.answer)) bad.push(`${where}: ${a.label} = ${a.answer} is not whole`);
      if (a.kind === "choice" && !a.options.includes(a.answer)) bad.push(`${where}: ${a.label} has no right option`);
      if (mark(a, shown(a)).state !== "right") bad.push(`${where}: ${a.label}, "${shown(a)}" is not taken`);
      for (const [v, why] of (a.slips ?? []) as [string | number, string][]) if (a.kind !== "logic" && mark(a, String(v)).state === "right") bad.push(`${where}: slip ${v} is right: ${why}`);
    }
  });
  expect(bad.slice(0, 40)).toEqual([]);
});

it("gives the same question for the same number, and others for others", () => {
  for (const d of DRILLS) {
    expect(question(d, 2, 7)).toEqual(question(d, 2, 7));
    expect(new Set(Array.from({ length: 40 }, (_, i) => JSON.stringify(question(d, 2, i + 1).question + JSON.stringify(question(d, 2, i + 1).figure ?? "")))).size, d.id).toBeGreaterThan(18);
  }
});

it("shows the answer in the worked solution", () => {
  const bad: string[] = [];
  each(25, (m, where) => {
    const text = m.steps.map((s) => s.explain).join("\n").replace(/[\\{}]/g, "").replace(/(\d),(?=\d{3}(?!\d))/g, "$1");
    for (const a of m.asks) {
      if (a.kind !== "number") continue;
      const found = (text.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number).some((n) => [a.answer, a.answer / 100].some((v) => Math.abs(n - v) <= (a.decimals ? 1.01 * 10 ** -Math.min(a.decimals, 2) : 1e-9)));
      if (!found) bad.push(`${where}: ${a.label} = ${a.answer}`);
    }
  });
  expect(bad.slice(0, 40)).toEqual([]);
});

it("reads answers the way they are typed", () => {
  expect(["1,200", "−4", "2/3", "12 ms", "1.5e3", " 7 % "].map(numberIn)).toEqual([1200, -4, 2 / 3, 12, 1500, 7]);
  expect(["", "abc", "1.2.3", "4/0"].map(numberIn)).toEqual([null, null, null, null]);
  const text = (answer: string, compare?: "loose" | "set" | "pairs" | "list"): Ask => ({ label: "", kind: "text", answer, form: "", compare });
  const state = (a: Ask, typed: string) => mark(a, typed).state;
  expect(state(text("1010 11"), "101011")).toBe("right");
  expect(state(text("AC", "set"), "{c, a}")).toBe("right");
  expect(state(text("A C D", "loose"), "a → c → d")).toBe("right");
  expect(state(text("AB, CD", "pairs"), "BA cd")).toBe("right");
  expect(state(text("AB, CD", "pairs"), "CD AB")).toBe("wrong");
  expect(state(text("12, 3", "list"), "[12 3]")).toBe("right");
  expect(state(text("12, 3", "list"), "1 23")).toBe("wrong");
  const n: Ask = { label: "", kind: "number", answer: 2 / 3, decimals: 2, slips: [[0.5, "half"]] };
  expect(["0.67", "0.66", "0.667", "2/3", "0.69", "0.5", "x"].map((t) => state(n, t))).toEqual(["right", "right", "right", "right", "wrong", "wrong", "unreadable"]);
  expect(mark(n, "0.5").why).toBe("half");
});

it("gives no sign away: an answer with a unit is never negative, so its keyboard needs no minus", () => {
  const below = DRILLS.flatMap((d) => ([1, 2, 3] as Level[]).flatMap((l) => Array.from({ length: 40 }, (_, i) => question(d, l, i + 1).asks.flatMap((a) => (a.kind === "number" && a.unit && a.answer < 0 ? [`${d.id}: ${a.label}`] : []))).flat()));
  expect([...new Set(below)]).toEqual([]);
  expect(DRILLS).toHaveLength(44);
});
