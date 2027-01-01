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

/** Web page to text. Pictures stay, by the name of their file. */
export function toText(html: string): string {
  const named = html
    .replace(/\[sound:[^\]]*\]|\[\/?latex\]|\[anki:[^\]]*\]/g, "")
    .replace(/<\/?anki-mathjax[^>]*>/gi, "")
    .replace(/<img\b[^>]*?\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))[^>]*>/gi, (_, a, b, c) => `\n\uE010${codeFor(name(a ?? b ?? c))}\uE011\n`)
    .replace(/<hr\b[^>]*>/gi, "\n")
    .replace(/<\/t[dh]\s*>\s*(?=<t[dh]\b)/gi, " | ")
    .replace(/<li\b[^>]*>/gi, "\n- ")
    .replace(/<\/?(?:li|ul|ol)\b[^>]*>/gi, "\n")
    .replace(/<(b|strong)\b[^>]*>([^<\n]+)<\/\1\s*>/gi, (_, _tag, x: string) => (x.trim() ? x.replace(x.trim(), () => `**${x.trim()}**`) : x));
  return cleanField(named)
    .replace(/\uE010([^\uE011]*)\uE011/g, (_, n) => pictureMark(n))
    .replace(/[ \t]+$/gm, "")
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
