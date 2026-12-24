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
  it("puts maths back as plain text inside a tag", () => {
    expect(renderMarkdown("[a](https://x.y/$z$)")).toBe('<p><a href="https://x.y/$z$" target="_blank" rel="noreferrer noopener">a</a></p>\n');
    expect(renderMarkdown("```$x$\ncode\n```")).toContain('class="language-$x$"');
  });
  it("lets no maths break out of an attribute", () => {
    for (const tex of ['" onmouseover="alert(1)', "><img src=x onerror=alert(1)>", '\\text{" onclick="alert(1)}']) {
      const maths = [`$${tex}$`, `$$${tex}$$`, `\\(${tex}\\)`, `\\[${tex}\\]`];
      for (const m of maths) {
        for (const src of [`[a](https://x.y/${m})`, `[a](<https://x.y/${m}>)`, `https://x.y/${m}`, "```" + m + "\ncode\n```"]) {
          const html = renderMarkdown(src);
          expect(html, src).not.toMatch(/<img/i);
          expect(html, src).not.toMatch(/(?:href|class)="[^"]*</);
          for (const tag of html.match(/<[a-z][^>]*>/g) ?? []) expect(tag.replace(/"[^"]*"/g, ""), src).not.toMatch(/\bon\w+=/i);
        }
      }
    }
  });
  it("ignores placeholders already in the text", () => {
    expect(renderMarkdown("\uE0000\uE000 and \uE0007\uE000")).toBe("<p>0 and 7</p>\n");
  });
  it("keeps the times signs of plain maths", () => {
    expect(renderMarkdown("0.9*pi_0 + 0.5*pi_1")).toBe("<p>0.9*pi_0 + 0.5*pi_1</p>\n");
    expect(renderMarkdown("(a+b)*(c+d)*2 `x*y*z`")).toBe("<p>(a+b)*(c+d)*2 <code>x*y*z</code></p>\n");
    expect(renderMarkdown("an *important* and **strong** word (*really*)")).toBe("<p>an <em>important</em> and <strong>strong</strong> word (<em>really</em>)</p>\n");
  });
  it("gives screen readers the maths as MathML", () => {
    expect(renderMarkdown("$x^2$")).toContain("<math");
  });
});
