import type { Cost } from "./problems/types";

/** What measured work says about how a program grows. */

const SHAPES: [Cost, (n: number) => number][] = [
  ["1", () => 1],
  ["log n", (n) => Math.log2(n)],
  ["n", (n) => n],
  ["n log n", (n) => n * Math.log2(n)],
  ["n²", (n) => n * n],
  ["n³", (n) => n ** 3],
  ["2ⁿ", (n) => 2 ** n],
];
const rank = (c: Cost) => SHAPES.findIndex(([s]) => s === c);

/** The curve that fits the points best, as a + b·f(n). Null with too few of them. */
export function fitCost(points: [number, number][]): Cost | null {
  if (points.length < 3) return null;
  const [lo, hi] = [points[0][1], points.at(-1)![1]];
  if (hi <= lo * 1.05) return "1";
  let best: [Cost, number] | null = null;
  for (const [name, f] of SHAPES.slice(1)) {
    const xs = points.map(([n]) => f(n)), ys = points.map(([, y]) => y);
    if (!Number.isFinite(xs.at(-1)!)) continue;
    // Each point counts by its own size, so the last one does not drown the others.
    const w = ys.map((y) => 1 / (y * y));
    const sum = (v: number[]) => v.reduce((a, b) => a + b, 0);
    const W = sum(w), mx = sum(xs.map((x, i) => x * w[i])) / W, my = sum(ys.map((y, i) => y * w[i])) / W;
    const slope = sum(xs.map((x, i) => w[i] * (x - mx) * (ys[i] - my))) / sum(xs.map((x, i) => w[i] * (x - mx) ** 2));
    const base = my - slope * mx;
    // A start below nothing is not a program.
    const from = Math.max(0, base), b = base < 0 ? sum(xs.map((x, i) => w[i] * x * ys[i])) / sum(xs.map((x, i) => w[i] * x * x)) : slope;
    const off = sum(xs.map((x, i) => w[i] * (from + b * x - ys[i]) ** 2));
    // A simpler curve wins unless the other is clearly better.
    if (!best || off < best[1] * 0.7) best = [name, off];
  }
  return best![0];
}

export const slower = (a: Cost, than: Cost) => rank(a) > rank(than);
export const costWord = (c: Cost) => `O(${c})`;
/** What twice the input does to the work. */
export const DOUBLED: Record<Cost, string> = {
  "1": "The work stays the same, however large the input is.",
  "log n": "Twice the input adds only a fixed amount of work.",
  n: "Twice the input takes twice the work.",
  "n log n": "Twice the input takes a little more than twice the work.",
  "n²": "Twice the input takes four times the work.",
  "n³": "Twice the input takes eight times the work.",
  "2ⁿ": "One more item takes about twice the work.",
};
