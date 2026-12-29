import { describe, expect, it } from "vitest";
import { writtenHtml } from "./written";

describe("a formula that is no valid LaTeX", () => {
  it("is written in plain words, not as red source", () => {
    const html = writtenHtml({ t: "draw", id: "d", shape: "math", latex: "\\text{Logs}\\rightarrow \\text{count(ts_i} < \\frac{T}" })!;
    expect(html).not.toMatch(/katex-error|cc0000|\\/);
    expect(html).toContain("Logs");
  });
  it("leaves good ones alone", () => expect(writtenHtml({ t: "draw", id: "d", shape: "math", latex: "\\frac{a}{b}" })).toContain("katex"));
});
