import { describe, expect, it } from "vitest";
import { renderMarkdown } from "./markdown";

describe("markdown from models and files", () => {
  it("never lets markup through", () => {
    for (const src of ["<img src=x onerror=alert(1)>", "[<img src=x onerror=alert(1)>](https://a.b)", "[x](javascript:alert(1))", "![<b onclick=a>](x)", "[a](https://a.b/\"onmouseover=\"alert(1))", "$\\href{javascript:alert(1)}{x}$"]) {
      const html = renderMarkdown(src);
      expect(html, src).not.toMatch(/<(?:img|b)\b|href="javascript|"\s*onmouseover=/i);
    }
  });
  it("keeps formatting and maths inside links", () => {
    expect(renderMarkdown("[**Ohm** $V$](https://a.b)")).toMatch(/<strong>Ohm<\/strong>.*katex/);
  });
  it("gives screen readers the maths as MathML", () => {
    expect(renderMarkdown("$x^2$")).toContain("<math");
  });
});
