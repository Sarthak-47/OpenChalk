import { describe, expect, it } from "vitest";
import { checkAnswer, checkStep, evaluateQuantity, sampleFunction } from "./verify";

describe("numeric and unit checking", () => {
  it("evaluates quantities with units into SI", () => {
    expect(evaluateQuantity("2 kN").value).toBeCloseTo(2000);
    expect(evaluateQuantity("2 kN").unit).toBe("(kg m) / s^2");
  });

  it("accepts a correct Ohm's law step", () => {
    expect(checkStep("12 V / (4 kohm)", "3 mA").ok).toBe(true);
  });

  it("catches a wrong number", () => {
    const r = checkStep("12 V / (4 kohm)", "30 mA");
    expect(r.ok).toBe(false);
    expect(r.reason).toMatch(/gives/);
  });

  it("catches a unit mismatch", () => {
    const r = checkStep("12 V / (4 kohm)", "3 V");
    expect(r.ok).toBe(false);
    expect(r.reason).toMatch(/Unit mismatch/);
  });

  it("accepts equivalent answers in other units", () => {
    expect(checkAnswer("12.5 kN", "12500 N").ok).toBe(true);
    expect(checkAnswer("0.5 m/s^2", "50 cm/s^2").ok).toBe(true);
  });

  it("reads common notation", () => {
    expect(evaluateQuantity("3 × 10^8 m/s").value).toBeCloseTo(3e8);
    expect(evaluateQuantity("2 Ω").unit).toBe("(kg m^2) / (s^3 A^2)");
  });

  it("blocks functions that escape the sandbox", () => {
    expect(() => evaluateQuantity('import({a: 1})')).toThrow();
  });

  it("samples a function for plotting", () => {
    const pts = sampleFunction("x^2", [-1, 1], 2);
    expect(pts.map((p) => p.y)).toEqual([1, 0, 1]);
  });
});

describe("answers written as sentences", () => {
  it("reads the value out of prose", () => {
    expect(checkAnswer("The time constant is 1 second.", "1 s").ok).toBe(true);
    expect(checkAnswer("I_3 = 1 A", "1000 mA").ok).toBe(true);
    expect(checkAnswer("a = 4.905 m/s^2", "4.9 m/s^2").ok).toBe(true);
    expect(checkAnswer("The current is 2 mA.", "about 2 mA").ok).toBe(true);
    expect(checkAnswer("The time constant is 1 second.", "1e8 s").ok).toBe(false);
    expect(checkAnswer("I_3 = 1 A", "1.09 A").ok).toBe(false);
  });
});
