import { describe, expect, it } from "vitest";
import { redactAnswers, type Solution } from "./solve";

describe("find-my-mistake never gives the answer away", () => {
  it("removes the verified values from issues and hints", () => {
    const sol = { answer: "2 mA", steps: [{ result: "6 kohm" }] } as unknown as Solution;
    const r = redactAnswers(
      { lines: [{ line: "I = 12/6k = 0.5 mA", ok: false, issue: "12 V divided by 6000 ohms equals 0.002 A (2 mA), not 0.5 mA" }], firstError: 0, hint: "The answer is 2 mA" },
      sol,
    );
    expect(r.lines[0].issue).not.toContain("2 mA");
    expect(r.hint).not.toContain("2 mA");
  });
});
