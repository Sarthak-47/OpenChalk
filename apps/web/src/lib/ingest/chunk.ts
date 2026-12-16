/**
 * Split extracted text into retrieval chunks. Each chunk keeps a locator
 * (page, slide, paragraph range) so every citation points somewhere real.
 */

export interface Segment {
  /** Where this text came from, e.g. "p. 3" or "slide 7". */
  locator: string;
  text: string;
}

export interface Chunk {
  locator: string;
  text: string;
}

export const CHUNK_CHARS = 1200;

export function normalizeWhitespace(text: string): string {
  return text.replace(/\r\n?/g, "\n").replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();
}

/** Chunk each segment on paragraph boundaries, never mixing locators. */
export function chunkSegments(segments: Segment[], maxChars = CHUNK_CHARS): Chunk[] {
  const out: Chunk[] = [];
  for (const seg of segments) {
    const text = normalizeWhitespace(seg.text);
    if (!text) continue;
    const paragraphs = text.split(/\n\n+/);
    let buf = "";
    const flush = () => {
      if (buf.trim()) out.push({ locator: seg.locator, text: buf.trim() });
      buf = "";
    };
    for (const p of paragraphs) {
      if (p.length > maxChars) {
        flush();
        for (let i = 0; i < p.length; i += maxChars) out.push({ locator: seg.locator, text: p.slice(i, i + maxChars).trim() });
        continue;
      }
      if (buf.length + p.length + 2 > maxChars) flush();
      buf += (buf ? "\n\n" : "") + p;
    }
    flush();
  }
  return out;
}
