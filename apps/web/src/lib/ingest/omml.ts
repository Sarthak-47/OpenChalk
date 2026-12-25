/**
 * Equations from Word and PowerPoint. Office keeps them in a format of its own
 * (OMML), which text readers skip without a word, so they are turned into LaTeX.
 */

interface Node {
  tag: string;
  attrs: string;
  kids: Node[];
  text: string;
}

export function decodeXml(s: string): string {
  return s
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

function parse(xml: string): Node {
  const root: Node = { tag: "", attrs: "", kids: [], text: "" };
  const open = [root];
  for (const m of xml.matchAll(/<(\/?)([\w:.-]+)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g)) {
    const top = open.at(-1)!;
    if (m[5] !== undefined) top.text += decodeXml(m[5]);
    else if (m[1]) {
      if (open.length > 1) open.pop();
    } else {
      const n: Node = { tag: m[2], attrs: m[3], kids: [], text: "" };
      top.kids.push(n);
      if (!m[4]) open.push(n);
    }
  }
  return root;
}

const FUNCTIONS = /^(?:sin|cos|tan|cot|sec|csc|sinh|cosh|tanh|arcsin|arccos|arctan|ln|log|exp|lim|max|min|det|sup|inf|gcd)$/;
const SIGNS: Record<string, string> = { "∑": "\\sum", "∏": "\\prod", "∫": "\\int", "∬": "\\iint", "∭": "\\iiint", "∮": "\\oint", "⋃": "\\bigcup", "⋂": "\\bigcap" };
const ACCENTS: Record<string, string> = { "\u0302": "\\hat", "\u0303": "\\tilde", "\u0304": "\\bar", "\u0305": "\\overline", "\u0307": "\\dot", "\u0308": "\\ddot", "\u20d7": "\\vec", "\u2192": "\\vec", "\u0301": "\\acute" };
const FENCES: Record<string, string> = { "{": "\\{", "}": "\\}", "‖": "\\|", "⟨": "\\langle ", "⟩": "\\rangle ", "⌊": "\\lfloor ", "⌋": "\\rfloor ", "⌈": "\\lceil ", "⌉": "\\rceil " };

/** Maths italics and the like as plain letters; signs LaTeX gives a meaning are escaped. */
const letters = (s: string) =>
  s
    .normalize("NFC")
    .replace(/[\u{1d400}-\u{1d7ff}\u210e]/gu, (c) => c.normalize("NFKC"))
    .replace(/[\\{}%#&$_]/g, (c) => (c === "\\" ? "\\backslash " : `\\${c}`));

function latex(n: Node): string {
  const kid = (tag: string) => n.kids.find((k) => k.tag === `m:${tag}`);
  const all = (k?: Node) => (k ? k.kids.map(latex).join("") : "");
  const part = (tag: string) => all(kid(tag)).trim();
  /** <m:fPr><m:type m:val="lin"/></m:fPr> */
  const prop = (name: string): string | undefined => {
    const p = n.kids.find((k) => k.tag.endsWith("Pr"))?.kids.find((k) => k.tag === `m:${name}`);
    return p && decodeXml(/m:val\s*=\s*["']([^"']*)["']/.exec(p.attrs)?.[1] ?? "");
  };
  const base = (tag = "e") => {
    const b = part(tag);
    return b.length > 1 && !/^\\[a-zA-Z]+$/.test(b) ? `{${b}}` : b;
  };
  switch (n.tag) {
    case "m:r": {
      const t = n.kids.filter((k) => k.tag === "m:t").map((k) => k.text).join("");
      const words = n.kids.some((k) => k.tag === "m:rPr" && k.kids.some((p) => p.tag === "m:nor"));
      return words && /[a-z]{2}/i.test(t) ? `\\text{${letters(t)}}` : letters(t);
    }
    case "m:f":
      return prop("type") === "lin" ? `${base("num")}/${base("den")}` : prop("type") === "noBar" ? `\\binom{${part("num")}}{${part("den")}}` : `\\frac{${part("num")}}{${part("den")}}`;
    case "m:sSup":
      return `${base()}^{${part("sup")}}`;
    case "m:sSub":
      return `${base()}_{${part("sub")}}`;
    case "m:sSubSup":
      return `${base()}_{${part("sub")}}^{${part("sup")}}`;
    case "m:sPre":
      return `{}_{${part("sub")}}^{${part("sup")}}${base()}`;
    case "m:rad":
      return part("deg") ? `\\sqrt[${part("deg")}]{${part("e")}}` : `\\sqrt{${part("e")}}`;
    case "m:nary": {
      const chr = prop("chr") ?? "∫";
      return `${SIGNS[chr] ?? chr}${part("sub") && `_{${part("sub")}}`}${part("sup") && `^{${part("sup")}}`} ${part("e")}`;
    }
    case "m:d": {
      const [l, r] = [prop("begChr") ?? "(", prop("endChr") ?? ")"].map((c) => (c ? (FENCES[c] ?? c) : "."));
      return `\\left${l}${n.kids.filter((k) => k.tag === "m:e").map((k) => all(k)).join(prop("sepChr") ?? "|")}\\right${r}`;
    }
    case "m:func": {
      const f = part("fName");
      return `${FUNCTIONS.test(f) ? `\\${f}` : f} ${base()}`;
    }
    case "m:m":
      return `\\begin{matrix}${n.kids.filter((k) => k.tag === "m:mr").map((r) => r.kids.map(all).join(" & ")).join(" \\\\ ")}\\end{matrix}`;
    case "m:eqArr":
      return `\\begin{aligned}${n.kids.filter((k) => k.tag === "m:e").map((k) => all(k)).join(" \\\\ ")}\\end{aligned}`;
    case "m:acc":
      return `${ACCENTS[prop("chr") ?? "\u0302"] ?? "\\hat"}{${part("e")}}`;
    case "m:bar":
      return `${prop("pos") === "top" ? "\\overline" : "\\underline"}{${part("e")}}`;
    case "m:limLow":
    case "m:limUpp": {
      const f = part("e");
      const op = FUNCTIONS.test(f) ? `\\${f}` : `\\operatorname*{${f}}`;
      return `${op}${n.tag === "m:limLow" ? "_" : "^"}{${part("lim")}}`;
    }
    default:
      return n.tag.endsWith("Pr") ? "" : all(n);
  }
}

/** One <m:oMath> as LaTeX, without dollar signs. */
export const ommlToLatex = (xml: string) => parse(xml).kids.map(latex).join("").replace(/\s+/g, " ").trim();

/** Every equation in a part of an Office file, given to `put` as text and written back in its place. */
export function withEquations(xml: string, put: (text: string) => string): string {
  const one = (m: string, wrap: string) => {
    const tex = ommlToLatex(m);
    return tex ? put(`${wrap}${tex}${wrap}`) : "";
  };
  return xml
    .replace(/<m:oMathPara(?:\s[^>]*)?>[\s\S]*?<\/m:oMathPara>/g, (para) => [...para.matchAll(/<m:oMath(?:\s[^>]*)?>[\s\S]*?<\/m:oMath>/g)].map((m) => one(m[0], "$$")).join(""))
    .replace(/<m:oMath(?:\s[^>]*)?>[\s\S]*?<\/m:oMath>/g, (m) => one(m, "$"));
}
