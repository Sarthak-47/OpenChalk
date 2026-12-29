import { describe, expect, it } from "vitest";
import { factLines, factsFor } from "./facts";

describe("checked facts for the tutor", () => {
  it.each([
    ["Why does TCP need TIME_WAIT, and what happens on a busy server?", "2 MSL"],
    ["Why does a transformer divide by the square root of d_k?", "variance d_k"],
    ["Why do databases use B+ trees for indexes instead of hash tables?", "leaves are linked"],
    ["Show me with code how two threads deadlock.", "circular wait"],
    ["Design a rate limiter for an API running on 50 servers.", "Token bucket"],
    ["When is a MOSFET in saturation?", "V_DS >= V_GS"],
  ])("%s", (question, part) => expect(factsFor(question)).toContain(part));
  it("stays out of other questions", () => {
    for (const q of ["What caused the French Revolution?", "Integrate x^2 from 0 to 3.", "Go on.", "Who was Napoleon?"]) expect(factLines(q)).toBe("");
  });
  it("gives a small model no more than it can hold", () => {
    const all = "deadlock mutex page table TIME_WAIT quicksort heap transformer LSTM PCA cache beam carnot";
    expect(factsFor(all).split("\n")).toHaveLength(3);
    expect(factsFor(all).length).toBeLessThan(2400);
  });
});
