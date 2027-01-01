import { cleanField } from "../import";
import { pictureMark } from "../pictures";

/** One side of an Anki card: its template filled in with the fields of the note, as plain text with maths. */

export type Fields = Map<string, string>;
export interface Side {
  /** For a cloze: which gap this card asks about, from 1. */
  gap?: number;
  back: boolean;
}

/** {{c2::text::hint}} by its brackets, since one gap can hold another. */
export function cloze(text: string, { gap, back }: Side): string {
  let out = "", i = 0;
  while (i < text.length) {
    const m = /\{\{c(\d+)::/g;
    m.lastIndex = i;
    const hit = m.exec(text);
    if (!hit) return out + text.slice(i);
    out += text.slice(i, hit.index);
    let depth = 1, j = m.lastIndex;
    while (j < text.length && depth) {
      if (text.startsWith("{{c", j) && /^\{\{c\d+::/.test(text.slice(j, j + 12))) {
        depth++;
        j += 3;
      } else if (text.startsWith("}}", j)) {
        depth--;
        j += 2;
      } else j++;
    }
    if (depth) return out + text.slice(hit.index); // it never closes: then it is no gap
    let inner = text.slice(m.lastIndex, j - 2), hint = "";
    // LaTeX can end a gap with a bracket of its own: \frac{a}{b}}}
    while (text[j] === "}" && (inner.match(/\{/g)?.length ?? 0) > (inner.match(/\}/g)?.length ?? 0)) {
      inner += "}";
      j++;
    }
    const cut = inner.lastIndexOf("::");
    if (cut >= 0 && !inner.slice(cut).includes("}}")) [inner, hint] = [inner.slice(0, cut), inner.slice(cut + 2)];
    const before = text.slice(0, hit.index);
    const maths = before.lastIndexOf("\\(") > before.lastIndexOf("\\)") || before.lastIndexOf("\\[") > before.lastIndexOf("\\]");
    const shown = cloze(inner, { gap, back });
    if (Number(hit[1]) !== gap) out += shown;
    else if (back) out += maths ? shown : `<b>${shown}</b>`;
    else out += maths ? `\\boxed{${hint ? `\\text{${hint}}` : "\\;?\\;"}}` : hint ? `____ (${hint})` : "____";
    i = j;
  }
  return out;
}

/** What the gaps of a cloze hide, for the back of a card. */
export function hidden(text: string, gap: number): string {
  const found: string[] = [];
  const marked = cloze(text, { gap, back: true });
  for (const m of marked.matchAll(/<b>([\s\S]*?)<\/b>/g)) found.push(m[1]);
  return found.join(", ");
}

const filled = (s: string | undefined) => !!s && s.replace(/<(?!img)[^>]*>|&nbsp;|\s/gi, "") !== "";

export function fill(template: string, fields: Fields, side: Side): string {
  let t = template.replace(/<!--[\s\S]*?-->/g, "").replace(/<(script|style)\b[\s\S]*?<\/\1\s*>/gi, "");
  // {{#Field}} and {{^Field}}, innermost first.
  for (let n = 0; n < 50; n++) {
    const was = t;
    t = t.replace(/\{\{([#^])([^{}]+)\}\}((?:(?!\{\{[#^])[\s\S])*?)\{\{\/\2\}\}/g, (_, kind, name, inner) => {
      const has = /^c\d+$/.test(name.trim()) ? name.trim() === `c${side.gap}` : filled(fields.get(name.trim()));
      return has === (kind === "#") ? inner : "";
    });
    if (t === was) break;
  }
  return t.replace(/\{\{([^{}]+)\}\}/g, (_, whole: string) => {
    const parts = whole.trim().split(":").map((p) => p.trim());
    const name = parts.pop()!, filters = parts;
    if (name === "FrontSide" || !fields.has(name)) return "";
    // A box to type in, or a hint to fold out, would give the answer away on the front.
    if (!side.back && filters.some((f) => f === "type" || f.startsWith("hint") || f.startsWith("tts"))) return "";
    const value = fields.get(name)!;
    return filters.includes("cloze") || filters.some((f) => f === "cloze-only") ? cloze(value, side) : value;
  });
}

const SIGNS: Record<string, string> = {
  alpha: "α", beta: "β", gamma: "γ", delta: "δ", epsilon: "ε", eta: "η", theta: "θ", lambda: "λ", mu: "μ", nu: "ν", pi: "π", rho: "ρ", sigma: "σ", tau: "τ", phi: "φ", psi: "ψ", omega: "ω",
  Gamma: "Γ", Delta: "Δ", Theta: "Θ", Lambda: "Λ", Pi: "Π", Sigma: "Σ", Phi: "Φ", Psi: "Ψ", Omega: "Ω",
  rarr: "→", larr: "←", uarr: "↑", darr: "↓", harr: "↔", rArr: "⇒", lArr: "⇐", hArr: "⇔", deg: "°", plusmn: "±", times: "×", divide: "÷", middot: "·", sdot: "⋅", micro: "µ",
  le: "≤", ge: "≥", ne: "≠", asymp: "≈", equiv: "≡", prop: "∝", infin: "∞", radic: "√", sum: "∑", prod: "∏", int: "∫", part: "∂", nabla: "∇", isin: "∈", notin: "∉", sub: "⊂", sup: "⊃", sube: "⊆", cup: "∪", cap: "∩",
  empty: "∅", forall: "∀", exist: "∃", and: "∧", or: "∨", not: "¬", perp: "⊥", ang: "∠", prime: "′", sup2: "²", sup3: "³", frac12: "½", frac14: "¼", ndash: "–", mdash: "—", hellip: "…", bull: "•", lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”", apos: "'",
};
/** Signs by name or number. The five that matter to a web page itself are left for the end. */
const signs = (s: string) =>
  s.replace(/&(?:#(\d{2,6})|#x([\da-f]{2,5})|([a-z]+\d*));/gi, (all, n, x, word) => {
    if (word) return Object.hasOwn(SIGNS, word) ? SIGNS[word] : all;
    const code = n ? Number(n) : parseInt(x, 16);
    return code >= 160 && code <= 0x10ffff ? (code === 160 ? " " : String.fromCodePoint(code)) : all;
  });
/** Code as it was typed: its spaces and line ends count. */
const typed = (html: string) =>
  cleanField("\uE014" + html.replace(/<br\b[^>]*>\n?/gi, "\n").replace(/<\/(?:div|p)\s*>/gi, "\n").replace(/<\/?[a-z][^<>]*>/gi, "").replace(/^\s*\n/, "")).replace("\uE014", "").trimEnd();

function table(html: string): string {
  const rows = [...html.matchAll(/<tr\b[^>]*>([\s\S]*?)(?=<tr\b|<\/table|$)/gi)].map((r) =>
    [...r[1].matchAll(/<t[dh]\b[^>]*>([\s\S]*?)(?=<t[dh]\b|<\/tr|$)/gi)].map((c) => c[1].replace(/<br\b[^>]*>|<\/(?:div|p|li)\s*>|\n/gi, " ").replace(/<\/t[dh]\s*>/gi, "").replace(/\|/g, "/").trim()),
  ).filter((r) => r.length);
  const wide = Math.max(0, ...rows.map((r) => r.length));
  if (rows.length < 2 || wide < 2) return `\n${rows.map((r) => r.join(" ")).join("\n")}\n`;
  const line = (r: string[]) => `| ${Array.from({ length: wide }, (_, i) => r[i] ?? "").join(" | ")} |`;
  return `\n\n${[line(rows[0]), line(Array(wide).fill("---")), ...rows.slice(1).map(line)].join("\n")}\n\n`;
}

/** Web page to text. Pictures stay, by the name of their file; so do code, lists, tables and bold words. */
export function toText(html: string): string {
  const kept: string[] = [];
  const keep = (s: string) => `\uE012${kept.push(s) - 1}\uE013`;
  const named = signs(html)
    .replace(/\[sound:[^\]]*\]|\[\/?latex\]|\[anki:[^\]]*\]/g, "")
    .replace(/<\/?anki-mathjax[^>]*>/gi, "")
    .replace(/<img\b[^>]*?\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))[^>]*>/gi, (_, a, b, c) => `\n\uE010${codeFor(name(a ?? b ?? c))}\uE011\n`)
    .replace(/<pre\b[^>]*>([\s\S]*?)<\/pre\s*>/gi, (_, c) => (typed(c).trim() ? `\n\n${keep(`\`\`\`\n${typed(c)}\n\`\`\``)}\n\n` : ""))
    .replace(/<code\b[^>]*>([^\n`]*?)<\/code\s*>/gi, (_, c) => (typed(c).trim() && !typed(c).includes("\n") ? keep(`\`${typed(c).trim()}\``) : c))
    .replace(/<table\b[^>]*>([\s\S]*?)<\/table\s*>/gi, (_, t) => table(t))
    .replace(/<hr\b[^>]*>/gi, "\n")
    .replace(/<ol\b[^>]*>((?:(?!<[ou]l\b)[\s\S])*?)<\/ol\s*>/gi, (_, items) => {
      let n = 0;
      return `\n${items.replace(/<li\b[^>]*>/gi, () => `\n${++n}. `)}\n`;
    })
    .replace(/<li\b[^>]*>/gi, "\n- ")
    .replace(/<\/?(?:li|ul|ol)\b[^>]*>/gi, "\n")
    .replace(/<(b|strong)\b[^>]*>([^<\n]+)<\/\1\s*>/gi, (_, _tag, x: string) => (x.trim() ? x.replace(x.trim(), () => `**${x.trim()}**`) : x));
  return cleanField(named)
    .replace(/[ \t]+$/gm, "")
    // "#include" and "1986. A year" are no heading and no list.
    .replace(/^(#{1,6})(?=\s)/gm, "\\$1")
    .replace(/^(\d{4,})\.(?=\s)/gm, "$1\\.")
    .replace(/(?<=^(?:- |\d+\. )[^\n]*)\n{2,}(?=(?:- |\d+\. ))/gm, "\n")
    .replace(/\uE010([^\uE011]*)\uE011/g, (_, n) => pictureMark(n))
    .replace(/\uE012(\d+)\uE013/g, (_, n) => kept[Number(n)])
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** A file's name with nothing in it that would end the mark it stands in. */
export const codeFor = (file: string) => encodeURIComponent(file).replace(/[()]/g, (c) => `%${c.charCodeAt(0).toString(16)}`);

/** The name of a file as the package knows it. */
function name(src: string): string {
  const plain = src.replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;/g, "'");
  try {
    return decodeURIComponent(plain);
  } catch {
    return plain;
  }
}
