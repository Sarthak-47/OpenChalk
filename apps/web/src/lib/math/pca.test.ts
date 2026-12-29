import { describe, expect, it } from "vitest";
import { algorithmFor } from "./algorithms";
import { symmetricEigen } from "./pca";

const run = (problem: string, input: unknown) => {
  const a = algorithmFor(problem)!;
  return a.run(a.schema.parse(input), problem);
};
const ask = "Run PCA on the points (2,0), (0,2), (3,3), (-1,-1). Use the sample covariance. Give the covariance matrix, the first principal component and the fraction of variance it explains.";
const points = [[2, 0], [0, 2], [3, 3], [-1, -1]];

describe("PCA", () => {
  it("gives the direction of the largest spread, not the smallest", () => {
    const t = run(ask, { points, divideBy: "n - 1" })!;
    expect(t.answer).toBe("covariance matrix: $\\begin{bmatrix}3.333 & 2 \\\\ 2 & 3.333\\end{bmatrix}$\n\nfirst principal component: $[0.7071,\\ 0.7071]$\n\nfraction of the variance it explains: $0.8$");
    expect(t.sure).toBe(true);
  });
  it("is not sure when a point was missed, turned round or divided by the wrong number", () => {
    for (const input of [{ points: points.slice(0, 3), divideBy: "n - 1" }, { points: [[2, 0], [0, 2], [3, 3], [1, 1]], divideBy: "n - 1" }, { points, divideBy: "n" }]) expect(run(ask, input)?.sure ?? false).toBe(false);
  });
  it("reads features given as rows", () => {
    const p = "PCA by hand: x = 1, 2, 3, 4 and y = 2, 4, 5, 9. Find the first principal component with the sample covariance.";
    expect(run(p, { points: [[1, 2], [2, 4], [3, 5], [4, 9]], divideBy: "n - 1" })!.sure).toBe(true);
  });
  it("has eigenvectors that fit the matrix", () => {
    const a = [[4, 1, -2], [1, 3, 0.5], [-2, 0.5, 6]];
    for (const { value, vector } of symmetricEigen(a)) a.forEach((r, i) => expect(r.reduce((s, x, j) => s + x * vector[j], 0)).toBeCloseTo(value * vector[i], 8));
  });
  it("leaves other PCA questions alone", () => {
    expect(algorithmFor("Project the points (2,0), (0,2), (3,3) on the first principal component.")).toBeNull();
    expect(algorithmFor("Explain why PCA needs centred data.")).toBeNull();
  });
});

describe("failure and repair times", () => {
  const p = "A server has a mean time between failures of 2000 hours and a mean time to repair of 4 hours. Find its availability and the expected downtime per year.";
  it("reads them without a model", () => {
    const a = algorithmFor(p)!;
    const t = a.run(a.read!(p), p)!;
    expect(t.answer).toBe("availability: **99.8004%** (0.998004)\n\ndowntime: **17.49 hours per year**");
    expect(t.sure).toBe(true);
  });
  it("turns minutes and days into hours", () => {
    const q = "MTBF is 30 days and MTTR is 45 minutes. What is the availability?";
    const a = algorithmFor(q)!;
    expect(a.run(a.read!(q), q)!.answer).toContain("0.998959");
  });
});
