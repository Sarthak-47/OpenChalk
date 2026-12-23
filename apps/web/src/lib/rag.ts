import type { DatabaseSync } from "node:sqlite";
import { allChunks, searchChunks, type ChunkRow } from "./db";

/**
 * Retrieval and citations. Context passages are labelled [C1], [C2]…; the
 * model cites a label plus a short exact quote, and we check that the quote
 * really appears in that passage before showing it as verified.
 */

export interface Citation {
  chunkId: string;
  source: string;
  locator: string;
  quote: string;
  verified: boolean;
}

export interface Context {
  chunks: ChunkRow[];
  text: string;
}

export function labelChunks(chunks: ChunkRow[]): Context {
  const text = chunks
    .map((c, i) => `[C${i + 1}] (${c.source_name ?? "source"}, ${c.locator})\n${c.text}`)
    .join("\n\n---\n\n");
  return { chunks, text };
}

/** Best passages for a question; falls back to the start of the material. */
export function retrieve(db: DatabaseSync, setId: string, query: string, k = 6): Context {
  let hits = searchChunks(db, setId, query, k);
  if (hits.length === 0) hits = allChunks(db, setId).slice(0, k);
  return labelChunks(hits);
}

/** Split all chunks into windows that fit a model's context, in order. */
export function windows(chunks: ChunkRow[], maxChars = 14_000): ChunkRow[][] {
  const out: ChunkRow[][] = [];
  let cur: ChunkRow[] = [];
  let size = 0;
  for (const c of chunks) {
    if (size + c.text.length > maxChars && cur.length) {
      out.push(cur);
      cur = [];
      size = 0;
    }
    cur.push(c);
    size += c.text.length;
  }
  if (cur.length) out.push(cur);
  return out;
}

export function normalizeForMatch(s: string): string {
  return s
    .toLowerCase()
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, "-")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

const SUPERSCRIPT: Record<string, string> = { "⁰": "0", "¹": "1", "²": "2", "³": "3", "⁴": "4", "⁵": "5", "⁶": "6", "⁷": "7", "⁸": "8", "⁹": "9", "⁻": "-" };
const OPERATOR = /^[-+*/^=<>≤≥≠±√%]$/;
const isNumber = (t?: string) => !!t && /^-?[\d.]*\d$/.test(t);
const isOperand = (t?: string) => isNumber(t) || (!!t && /^(?:\p{L}|\(|\))$/u.test(t));

/**
 * The words, numbers and maths of a passage. Spacing, case and ordinary
 * punctuation do not count; a sign, an operator or a decimal point does, since
 * "x = -5" is not "x = 5".
 */
export function matchTokens(s: string): string[] {
  const plain = s
    .replace(/\\(?:cdot|times)(?![A-Za-z])/g, "*")
    .replace(/\\leq?(?![A-Za-z])/g, "≤")
    .replace(/\\geq?(?![A-Za-z])/g, "≥")
    .replace(/\\neq?(?![A-Za-z])/g, "≠")
    .replace(/\\pm(?![A-Za-z])/g, "±")
    .replace(/\\sqrt(?![A-Za-z])/g, "√")
    .replace(/\\[dt]?frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g, "($1)/($2)")
    .replace(/[⁰¹²³⁴-⁹⁻]+/g, (m) => `^${[...m].map((c) => SUPERSCRIPT[c]).join("")}`)
    .replace(/\*\*|__/g, "")
    .replace(/[−–—]/g, "-")
    .replace(/[×·⋅∙]/g, "*")
    .replace(/÷/g, "/")
    .replace(/(\d),(?=\d{3}(?!\d))/g, "$1")
    .replace(/[_\\{}$]/g, "");
  const raw = [...plain.matchAll(/\d+(?:\.\d+)?|\.\d+|\p{L}+|[-+*/^=<>≤≥≠±√%()]/gu)];
  const out: string[] = [];
  raw.forEach((m, i) => {
    const t = m[0];
    const prev = out.at(-1);
    const next = raw[i + 1];
    if (/^[\d.]/.test(t)) {
      const n = t.startsWith(".") ? `0${t}` : t;
      // A minus with nothing to subtract from belongs to the number.
      if (prev === "-" && !isOperand(out.at(-2)) && !/^\p{L}+$/u.test(out.at(-2) ?? "")) out.splice(-1, 1, `-${n}`);
      else out.push(n);
    } else if (/^\p{L}/u.test(t)) {
      // mA and MA are a billion apart, so a unit's m or M keeps its case.
      out.push(isNumber(prev) && /^[mM]\p{L}$/u.test(t) ? t : t.toLowerCase());
    } else if (t === "-") {
      // Keep a minus; drop a hyphen (short-circuit, x-axis) and a dash or bullet in prose.
      const touches = next && next.index === m.index + 1;
      const after = next?.[0];
      if ((isOperand(after) || after === "√") && (touches || isOperand(prev) || OPERATOR.test(prev ?? ""))) out.push(t);
    } else if (t === "*" || t === "/" || t === "+") {
      if (isOperand(prev) || isOperand(next?.[0])) out.push(t);
    } else out.push(t);
  });
  // Brackets matter only where they group a sum: V/(R1+R2).
  const open: number[] = [];
  const keep = new Set<number>();
  out.forEach((t, i) => {
    if (t === "(") open.push(i);
    if (t !== ")") return;
    const o = open.pop();
    const grouped = o !== undefined && out.slice(o + 1, i).some((x) => OPERATOR.test(x));
    if (grouped && (OPERATOR.test(out[o - 1] ?? "") || OPERATOR.test(out[i + 1] ?? ""))) keep.add(o).add(i);
  });
  return out.filter((t, i) => (t !== "(" && t !== ")") || keep.has(i));
}

/** True when the quote is in the text, whatever its case, punctuation and spacing. */
export function quoteAppears(text: string, quote: string): boolean {
  const q = matchTokens(quote);
  if (q.join(" ").length < 4) return false;
  // A long word may be cut off at either end of a quote; a number or symbol may not.
  const cut = (t: string) => (/^\p{L}{4,}$/u.test(t) ? "" : " ");
  return ` ${matchTokens(text).join(" ")} `.includes(cut(q[0]) + q.join(" ") + cut(q.at(-1)!));
}

/** Resolve a model citation like {ref: "C3", quote: "..."} against the context. */
export function resolveCitation(ctx: Context, ref: string | undefined, quote: string | undefined): Citation | null {
  const n = Number(String(ref ?? "").replace(/[^0-9]/g, ""));
  const chunk = ctx.chunks[n - 1];
  if (!chunk) return null;
  const q = (quote ?? "").trim();
  return {
    chunkId: chunk.id,
    source: chunk.source_name ?? "source",
    locator: chunk.locator,
    quote: q,
    verified: q ? quoteAppears(chunk.text, q) : false,
  };
}

export const CITE_RULES = `Ground everything in the numbered passages. For each claim give "ref" (a passage label like "C2") and "quote": a short phrase copied word for word from that passage (5 to 20 words). Never invent quotes. If the passages do not support something, leave it out.`;
