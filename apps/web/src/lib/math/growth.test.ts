import { describe, expect, it } from "vitest";
import { asksGrowth, isTrace, masterTheorem } from "./growth";

describe("running times", () => {
  it.each([
    ["Solve the recurrence T(n) = 4T(n/2) + n^2 with the Master theorem and give the tight bound.", "\\Theta(n^{2} \\log n)"],
    ["T(n) = 2T(n/2) + n", "\\Theta(n \\log n)"],
    ["T(n) = 2 T(n/2) + n log n. Find the bound.", "\\Theta(n \\log^{2} n)"],
    ["T(n) = T(n/2) + 1", "\\Theta(\\log n)"],
    ["T(n) = T(n/2) + Θ(1)", "\\Theta(\\log n)"],
    ["T(n) = 7T(n/2) + 18n^2", "\\Theta(n^{\\log_{2} 7})"],
    ["$T(n) = 3T\\left(\\frac{n}{4}\\right) + n \\log n$", "\\Theta(n \\log n)"],
    ["T(n) = 8T(n/2) + 1000n²", "\\Theta(n^{3})"],
    ["T(n) = 2T(n/4) + sqrt(n)", "\\Theta(\\sqrt{n} \\log n)"],
    ["T(n) = 3T(n/2) + cn", "\\Theta(n^{\\log_{2} 3})"],
  ])("%s", (problem, bound) => expect(masterTheorem(problem)?.bound).toBe(bound));
  it("leaves other recurrences alone", () => {
    for (const p of ["T(n) = T(n-1) + n", "T(n) = 2T(n/2) + n/log n", "T(n) = T(n/3) + T(2n/3) + n", "Find the current."]) expect(masterTheorem(p), p).toBeNull();
  });
  it("knows an algorithm to carry out from a sum", () => {
    expect(isTrace("Solve the 0/1 knapsack problem by dynamic programming: capacity 9, weights 2, 3, 4, 5")).toBe(true);
    expect(isTrace("Find the average waiting time under round robin with a quantum of 2 ms.")).toBe(true);
    expect(isTrace("An L1 cache has a hit time of 1 ns and a miss rate of 5%. Find the average memory access time.")).toBe(false);
    expect(isTrace("A 12 V battery feeds 4 ohm and 2 ohm in series. Find the current.")).toBe(false);
  });
  it("knows when a bound is asked for", () => {
    expect(asksGrowth("What is the time complexity of merge sort?")).toBe(true);
    expect(asksGrowth("Find T, the tension in the rope, for a 5 kg load.")).toBe(false);
  });
});
