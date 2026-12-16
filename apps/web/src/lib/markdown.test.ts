import { describe, expect, it } from "vitest";
import { renderMarkdown } from "./markdown";

describe("markdown with maths", () => {
  it("renders inline and display LaTeX", () => {
    const html = renderMarkdown("Ohm: $V = IR$\n\n$$P = I^2 R$$");
    expect(html).toContain("katex");
    expect(html).toContain("katex-display");
  });

  it("keeps underscores inside maths intact", () => {
    expect(renderMarkdown("$v_{max} = a_t t$")).not.toContain("<em>");
  });

  it("escapes raw HTML from the model", () => {
    const html = renderMarkdown('<script>alert(1)</script> <img src=x onerror="y">');
    expect(html).not.toContain("<script>");
    expect(html).not.toContain("<img");
  });

  it("does not treat currency as maths", () => {
    expect(renderMarkdown("costs $5 and $6")).not.toContain("katex");
  });
});
