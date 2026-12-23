import { describe, expect, it } from "vitest";
import { parseModelJson } from "./json";

const latex = (raw: string) => (parseModelJson(`{"x":"${raw}"}`) as { x: string }).x;

describe("LaTeX inside JSON from a model", () => {
  it("keeps commands written with one backslash", () => {
    for (const c of ["\\frac{V}{R}", "\\theta", "\\beta", "\\nabla L", "\\sum_i x_i", "\\sigma(z)", "\\text{ohm}", "\\rho", "\\right)", "\\underline{x}", "\\times 2", "\\neq 0", "\\{a\\}"]) expect(latex(c)).toBe(c);
  });
  it("keeps commands written correctly with two", () => {
    for (const c of ["\\\\frac{V}{R}", "\\\\theta", "\\\\nabla L", "\\\\sum_i"]) expect(latex(c)).toBe(c.slice(1));
  });
  it("leaves real escapes alone", () => {
    expect(latex("one\\ntwo\\tthree \\\"four\\\" \\u03a9")).toBe('one\ntwo\tthree "four" Ω');
    expect(latex("line\\nnext line\\nto do\\ntheta")).toBe("line\nnext line\nto do\ntheta");
  });
  it("keeps matrix rows", () => {
    expect(latex("1 & 2 \\\\\\\\ 3 & 4")).toBe("1 & 2 \\\\ 3 & 4");
  });
});
