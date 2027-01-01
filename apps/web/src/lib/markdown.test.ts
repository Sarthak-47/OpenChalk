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
  it("shows symbols a model left without dollar signs", () => {
    const count = (s: string) => renderMarkdown(s).match(/class="katex"/g)?.length ?? 0;
    expect(count("Here V_th = 12 V and R_{L1} is 600 \\Omega, so I_sc = \\frac{V_th}{R_th}.")).toBe(5);
    expect(count("$V_{th}$ and V_th, at \\theta_1")).toBe(3);
    expect(renderMarkdown("V_th")).toContain("V_{th}</annotation>");
  });
  it("leaves code and names alone", () => {
    for (const s of ["`V_th`", "```py\nx_1 = 2\n```", "call a_b_c or n_(3)", "open x_1.csv", "max_value and my_list", "see https://x.org/A_b", "C:\\mu"]) expect(renderMarkdown(s), s).not.toContain("katex");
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
