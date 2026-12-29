import { z } from "zod";
import type { Algorithm } from "./algorithms";

/** Principal components of a handful of points, and the availability of one machine from its repair times. */

const four = (x: number) => String(Object.is(x, -0) ? 0 : Number((Math.abs(x) < 1e-10 ? 0 : x).toPrecision(4)));
const vec = (v: number[]) => `[${v.map(four).join(",\\ ")}]`;
const grid = (m: number[][]) => `\\begin{bmatrix}${m.map((r) => r.map(four).join(" & ")).join(" \\\\ ")}\\end{bmatrix}`;

/** Eigenvalues, largest first, with their unit vectors, of a symmetric matrix (Jacobi). */
export function symmetricEigen(a: number[][]): { value: number; vector: number[] }[] {
  const n = a.length;
  const m = a.map((r) => [...r]);
  const v: number[][] = a.map((_, i) => a.map((__, j) => (i === j ? 1 : 0)));
  for (let sweep = 0; sweep < 60; sweep++) {
    let [p, q] = [0, 1];
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) if (Math.abs(m[i][j]) > Math.abs(m[p][q])) [p, q] = [i, j];
    if (Math.abs(m[p][q]) < 1e-14) break;
    const t = 0.5 * Math.atan2(2 * m[p][q], m[q][q] - m[p][p]);
    const [c, s] = [Math.cos(t), Math.sin(t)];
    for (let k = 0; k < n; k++) [m[k][p], m[k][q]] = [c * m[k][p] - s * m[k][q], s * m[k][p] + c * m[k][q]];
    for (let k = 0; k < n; k++) [m[p][k], m[q][k]] = [c * m[p][k] - s * m[q][k], s * m[p][k] + c * m[q][k]];
    for (let k = 0; k < n; k++) [v[k][p], v[k][q]] = [c * v[k][p] - s * v[k][q], s * v[k][p] + c * v[k][q]];
  }
  return m
    .map((r, i) => {
      const vector = v.map((row) => row[i]);
      // Both directions are right; the one whose largest part is positive is shown.
      const big = vector.reduce((x, y) => (Math.abs(y) > Math.abs(x) + 1e-9 ? y : x));
      return { value: r[i], vector: vector.map((x) => (big < 0 ? -x : x)) };
    })
    .sort((x, y) => y.value - x.value);
}

const Points = z.object({
  points: z.array(z.array(z.number()).min(2).max(4)).min(3).max(20).describe("One row for each point (example, sample), with its coordinates in order"),
  divideBy: z.enum(["n - 1", "n"]).describe("n - 1 for the sample covariance, also when the question does not say. n for the population covariance"),
});

export const pca: Algorithm<z.infer<typeof Points>> = {
  name: "PCA",
  schema: Points,
  run({ points, divideBy }, problem) {
    const size = points[0].length;
    if (points.some((p) => p.length !== size)) return null;
    const by = divideBy === "n" ? points.length : points.length - 1;
    const axes = points[0].map((_, j) => j);
    const mean = axes.map((j) => points.reduce((s, p) => s + p[j], 0) / points.length);
    const centred = points.map((p) => p.map((x, j) => x - mean[j]));
    const cov = axes.map((i) => axes.map((j) => centred.reduce((s, p) => s + p[i] * p[j], 0) / by));
    const eigen = symmetricEigen(cov);
    const total = eigen.reduce((s, e) => s + e.value, 0);
    // All points the same, or no direction better than the next.
    if (!(total > 1e-12) || eigen[0].value - eigen[1].value < 1e-9 * total) return null;
    const share = eigen.map((e) => Math.max(0, e.value) / total);
    const list = (v: number[]) => v.map(four).join(",\\; ");

    const text = problem.replace(/[\u2212\u2013](?=\s*\d)/g, "-");
    const numbers = (text.match(/(?<![\w)\]]\s*)-\s*\d+(?:\.\d+)?|\d*\.?\d+/g) ?? []).map((n) => Number(n.replace(/\s/g, "")));
    const inRow = (v: number[]) => numbers.some((_, i) => v.every((x, k) => numbers[i + k] === x));
    const read = points.flat();
    const stands = inRow(read) || axes.every((j) => inRow(points.map((p) => p[j])));
    // A number left over in the question may be a point that was missed.
    const spare = numbers.filter((n) => !read.includes(n) && ![1, 2, size, points.length].includes(n));
    return {
      concept: "The first principal component is the direction in which the points spread most: the eigenvector of the covariance matrix with the largest eigenvalue.",
      givens: [{ symbol: "points", value: points.map((p) => `(${p.map(four).join(", ")})`).join(", "), meaning: divideBy === "n" ? "divided by n: population covariance" : "divided by n - 1: sample covariance" }],
      steps: [
        { title: "Centre the points", explain: `The mean is $${vec(mean)}$. Take it away from every point:\n\n$$${grid(centred)}$$` },
        { title: "Covariance matrix", explain: `Multiply the centred columns with each other, add up and divide by $${divideBy} = ${by}$:\n\n$$C = ${grid(cov)}$$` },
        { title: "Eigenvalues and eigenvectors", explain: eigen.map((e, i) => `$\\lambda_${i + 1} = ${four(e.value)}$ with $v_${i + 1} = ${vec(e.vector)}$`).join("\n\n") + `\n\nCheck: they add up to $${four(total)}$, and so does the diagonal of $C$. The sign of a vector is free: $-v$ is the same direction.` },
        { title: "Variance explained", explain: `Each eigenvalue over their sum: $${list(share)}$.` },
      ],
      answer: `covariance matrix: $${grid(cov)}$\n\nfirst principal component: $${vec(eigen[0].vector)}$\n\nfraction of the variance it explains: $${four(share[0])}$`,
      sure: stands && spare.length === 0 && (divideBy === "n" ? /\bpopulation\b|\b(?:divid\w* by|1\s*\/|over) (?:n|N)\b(?!\s*-)/.test(text) : !/\bpopulation\b/i.test(text)),
    };
  },
};

const HOURS = { minutes: 1 / 60, hours: 1, days: 24, weeks: 168, months: 730, years: 8760 } as const;
const Unit = z.enum(["minutes", "hours", "days", "weeks", "months", "years"]);
const Repair = z.object({ up: z.number().positive().describe("Mean time between failures, or to failure"), upUnit: Unit, down: z.number().positive().describe("Mean time to repair"), downUnit: Unit });

export const repair: Algorithm<z.infer<typeof Repair>> = {
  name: "availability from failure and repair times",
  schema: Repair,
  read(problem) {
    const text = problem.replace(/(\d),(?=\d{3}(?!\d))/g, "$1");
    const after = (name: string) => [...text.matchAll(new RegExp(`(?:${name})\\)?[^\\d.;]{0,30}?(\\d+(?:\\.\\d+)?)\\s*(h|hrs?|hours?|min|minutes?|days?|weeks?|months?|years?)\\b`, "gi"))];
    const [up, down] = [after("\\bMTBF|\\bMTTF|mean time (?:between|to|before) failures?"), after("\\bMTTR|mean time to (?:repair|recover\\w*|restore)|mean repair time")];
    if (up.length !== 1 || down.length !== 1) return null;
    const unit = (u: string) => (/^h/i.test(u) ? "hours" : /^min/i.test(u) ? "minutes" : `${u.toLowerCase().replace(/s$/, "")}s`) as keyof typeof HOURS;
    return { up: Number(up[0][1]), upUnit: unit(up[0][2]), down: Number(down[0][1]), downUnit: unit(down[0][2]) };
  },
  run(q, problem) {
    const [up, down] = [q.up * HOURS[q.upUnit], q.down * HOURS[q.downUnit]];
    const share = up / (up + down);
    const span = /\b(?:per|a|each|every) (?:\d+[- ]day )?month|\bmonthly/i.test(problem) ? "month" : "year";
    const hours = span === "year" ? 8760 : 720;
    const off = (1 - share) * hours;
    const own = this.read!(problem);
    const long = off >= 1 ? `${four(off)} hours` : `${four(off * 60)} minutes`;
    return {
      concept: "Availability is the time it works, over the time it works plus the time it is being repaired.",
      givens: [
        { symbol: "MTBF", value: `${q.up} ${q.upUnit}`, meaning: "working, between two failures" },
        { symbol: "MTTR", value: `${q.down} ${q.downUnit}`, meaning: "until it works again" },
      ],
      steps: [
        { title: "Availability", explain: `$$A = \\frac{\\text{MTBF}}{\\text{MTBF} + \\text{MTTR}} = \\frac{${four(up)}}{${four(up)} + ${four(down)}} = ${Number(share.toFixed(6))}$$\n\nSome books count the repair as part of the MTBF. Then it is $1 - \\text{MTTR}/\\text{MTBF} = ${Number((1 - down / up).toFixed(6))}$, nearly the same.` },
        { title: `Downtime per ${span}`, explain: `$(1 - ${Number(share.toFixed(6))}) \\cdot ${hours}\\ \\text{h} = ${four(off)}\\ \\text{h}$.` },
      ],
      answer: `availability: **${Number((share * 100).toFixed(4))}%** (${Number(share.toFixed(6))})\n\ndowntime: **${long} per ${span}**`,
      sure: own !== null && own.up === q.up && own.down === q.down && own.upUnit === q.upUnit && own.downUnit === q.downUnit,
    };
  },
};
