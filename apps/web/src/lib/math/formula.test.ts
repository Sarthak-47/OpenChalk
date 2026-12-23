import { describe, expect, it } from "vitest";
import { checkAnswer, checkEquation, evaluateQuantity, isFormula, latexToPlain, numbersIn } from "./verify";

describe("formulas are not read as numbers", () => {
  it("leaves symbolic answers to SymPy", () => {
    for (const [a, b] of [["$\\frac{wL^2}{8}$", "w*L/8"], ["x^2 + 2*x", "5*x^3 + 2"], ["$\\frac{wL^2}{8}$", "0.125*w*L^2"]]) {
      const r = checkAnswer(a, b);
      expect(r.ok).toBe(false);
      expect(r.reason).toMatch(/^Could not/);
    }
  });
  it("still reads values, with units, LaTeX and words", () => {
    for (const v of ["3 mA", "9.81 m/s^2", "about 2 mA", "12.5 kN", "0.5"]) expect(isFormula(v), v).toBe(false);
    expect(checkAnswer("$\\frac{3}{4}$", "0.75").ok).toBe(true);
    expect(checkAnswer("$x = 2\\sqrt{5}$", "4.472").ok).toBe(true);
    expect(checkAnswer("The current is $3 \\text{ mA}$.", "3 mA").ok).toBe(true);
  });
  it("turns LaTeX into a calculator expression", () => {
    expect(evaluateQuantity(latexToPlain("\\frac{12}{2 \\cdot 3} + \\sqrt{16}")).value).toBe(6);
  });
  it("refuses lists, which could use up all memory", () => {
    for (const x of ["ones(20000,20000)", "[1,2]", "1:100000000", "zeros(9)"]) expect(() => evaluateQuantity(x), x).toThrow();
  });
});

describe("arithmetic inside an equation", () => {
  it("catches a wrong result", () => {
    expect(checkEquation("I = \\frac{12}{4000} = 0.003")).toEqual({ ok: true });
    expect(checkEquation("I = \\frac{12}{4000} = 0.3")?.ok).toBe(false);
    expect(checkEquation("w_1 = 0 - 0.1 \\cdot (-6) = 0.6")).toEqual({ ok: true });
    expect(checkEquation("w_2 = 0.6 - 0.1(-4.8) = 1.18")?.ok).toBe(false);
  });
  it("accepts rounding", () => {
    expect(checkEquation("\\sigma(0.5) = \\frac{1}{1+0.6065} \\approx 0.62")).toEqual({ ok: true });
  });
  it("says nothing about formulas, limits and matrices", () => {
    for (const l of ["V = IR", "\\sum_{i=1}^{3} i = 6", "A = \\begin{bmatrix}1\\end{bmatrix}", "x \\neq 3", "P(A|B) = 0.3"]) expect(checkEquation(l), l).toBeNull();
  });
});

describe("answers with several values", () => {
  it("reads lists, labelled values and matrices in order", () => {
    expect(numbersIn("$\\lambda_1 = 5, \\lambda_2 = 2$")).toEqual([5, 2]);
    expect(numbersIn("b0 = 0.5 and b1 = 1.4")).toEqual([0.5, 1.4]);
    expect(numbersIn("\\begin{bmatrix} 0 & 0 & 1 \\\\ -2 & 1 & 3 \\end{bmatrix}")).toEqual([0, 0, 1, -2, 1, 3]);
    expect(numbersIn("[[0, 1], [2, 3]]")).toEqual([0, 1, 2, 3]);
    expect(numbersIn("$\\frac{6}{7} \\approx 0.857$")[0]).toBeCloseTo(0.857);
    expect(numbersIn("$3\\sqrt{5}, \\sqrt{5}$")[0]).toBeCloseTo(6.708);
  });
});
