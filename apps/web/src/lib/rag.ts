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

/** True when the quote (ignoring case, punctuation and spacing) is in the text. */
export function quoteAppears(text: string, quote: string): boolean {
  const q = normalizeForMatch(quote);
  if (q.length < 4) return false;
  return normalizeForMatch(text).includes(q);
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
