import { describe, expect, it } from "vitest";
import { settle } from "./judge";
import { directive, FRESH } from "./policy";

const none = { asked: "", gives: "", sum: "" };

describe("what a student's number is", () => {
  const current = { asked: "4 kohm + 6 kohm", gives: "the current", sum: "12 V / (4 kohm + 6 kohm)" };
  it("sees a right answer to a later question", () => {
    expect(settle(current, "1.2 mA", "10 kΩ")).toEqual({ verdict: "ahead", note: "the current" });
    // The model took the current for what was asked.
    expect(settle({ ...none, asked: "12 V / (10 kohm)" }, "1.2 mA", "10 kΩ")?.verdict).toBe("ahead");
  });
  it("does not call a value wrong when only its own sum says so", () => {
    expect(settle(current, "3 mA", "10 kΩ")?.verdict).toBe("aside");
    expect(directive("aside", { ...FRESH, asked: "What is the total resistance?" }, "guided")).toMatch(/Do not call it right or wrong/);
  });
  it("puts right what the tutor expected wrongly", () => {
    expect(settle({ ...none, asked: "12 V / (10 kohm)" }, "1.2 mA", "3 mA")?.verdict).toBe("right");
  });
  it("tells a mix-up from skipping ahead", () => {
    const right = { asked: "12 kN * 4 / 6", gives: "the reaction at the right support", sum: "12 kN * 2 / 6" };
    expect(settle(right, "4 kN", "8 kN")).toEqual({ verdict: "wrong", note: "That is the reaction at the right support, not what was asked for." });
    expect(settle(right, "the right support carries 4 kN", "8 kN")?.verdict).toBe("ahead");
  });
  it("leaves a wrong value, or a sum without working, to the judge", () => {
    expect(settle({ ...none, asked: "4 kohm + 6 kohm" }, "2.4 kohm", "10 kΩ")).toBeNull();
    expect(settle({ ...none, asked: "2.4 kohm" }, "2.4 kohm", "10 kΩ")).toBeNull();
    expect(settle({ ...none, asked: "12 V / (10 kohm)" }, "1.2 A", "1.2 mA")).toBeNull();
  });
});
