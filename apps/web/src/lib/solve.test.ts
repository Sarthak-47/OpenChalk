import { describe, expect, it } from "vitest";
import { answerNames, checkFinalAnswer, givenLine, isLiteral, linesOf, nice, redactAnswers, type Solution, undefinedNames } from "./solve";
import { UnitCalculator } from "./math/verify";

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

describe("checking against the calculator", () => {
  it("keeps a matrix written over several lines together", () => {
    expect(linesOf("A = [[1,2],\n[3,4]]; det(A) # done")).toEqual(["A = [[1,2], [3,4]]", "det(A)"]);
  });
  it("does not accept the model's own number as a calculation", () => {
    for (const x of ["[0, 0.8]", "3.5", "b = [1, 2]"]) expect(isLiteral(x), x).toBe(true);
    for (const x of ["[b0, b1]", "12/4", "I", "5 - 3", "inv([[1,2],[3,4]])"]) expect(isLiteral(x), x).toBe(false);
  });
  it("spots names that no step defined", () => {
    const def = new Set(["A"]);
    expect(undefinedNames("lams = eigenvals(A)", def, new Set())).toEqual([]);
    expect(undefinedNames("numerator / denominator", def, new Set())).toEqual(["numerator", "denominator"]);
    expect(undefinedNames("diff(x^2, x)", def, new Set())).toEqual([]);
    expect(undefinedNames("(p - y) * x", new Set(["p", "x"]), new Set(["y"]))).toEqual(["y"]);
  });
  it("keeps units and names from step to step", () => {
    const c = new UnitCalculator();
    expect(c.run("I = 12 V / (2 kohm + 4 kohm)", "mA")?.text).toBe("2 mA");
    expect(c.run("P = I^2 * 4 kohm", "mW")?.text).toBe("16 mW");
  });
  it("marks answers with several values", async () => {
    const sol = { answer: "", answerValues: [5, 2], steps: [] } as unknown as Solution;
    expect((await checkFinalAnswer(sol, "2 and 5")).ok).toBe(true);
    expect((await checkFinalAnswer(sol, "5, 3")).ok).toBe(false);
    expect((await checkFinalAnswer(sol, "5")).ok).toBe(false);
  });
});

describe("names in the final answer", () => {
  it("shows calculator names as maths", () => {
    expect(["lam1", "x_bar", "A_inv", "b_0", "w_3", "grad_w1", "I", "\\lambda_1"].map(nice)).toEqual(["\\lambda_{1}", "\\bar{x}", "A^{-1}", "b_{0}", "w_{3}", "\\text{grad}_{w1}", "I", "\\lambda_1"]);
  });
  it("never puts one quantity's name on another", () => {
    const defined = new Set(["x_bar", "E", "lower", "upper"]);
    expect(answerNames(["x_bar", "E"], "[x_bar - E, x_bar + E]", defined)).toEqual([]);
    expect(answerNames(["x_bar", "E"], "[lower, upper]", defined)).toEqual(["\\text{lower}", "\\text{upper}"]);
    expect(answerNames(["b_0", "b_1"], "lstsq(X, y)", defined)).toEqual(["b_{0}", "b_{1}"]);
  });
  it("reads the values of the problem", () => {
    expect(givenLine("$w_0$", "0")).toBe("w_0 = 0");
    expect(givenLine("\\eta", "0.1")).toBe("eta = 0.1");
    expect(givenLine("V", "12 V")).toBe("V = 12 V");
    expect(givenLine("P", "[0.5, 0.5]")).toBe("P = [0.5, 0.5]");
    expect(givenLine("f(x)", "x^2")).toBeNull();
  });
});
