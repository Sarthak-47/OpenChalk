import type { DatabaseSync } from "node:sqlite";
import { toBase64 } from "../bytes";
import { addSource, type Source } from "../db";
import { chat, type ProviderConfig } from "../llm/providers";
import { cancelSignal } from "../llm/cancel";
import { transcribeRecording } from "../math/engine";
import { keepFile } from "../slides";
import { chunkSegments, type Segment } from "./chunk";
import { detectKind, extract, extractPlainText } from "./extract";

/**
 * Upload pipeline: detect → extract (with page/slide locators) → read images
 * and scanned pages with the vision model → chunk → store and index.
 */

export type Progress = (msg: string) => void;

const TRANSCRIBE_PROMPT = `Transcribe this page of study material exactly.
- Keep the reading order. Write equations in LaTeX between $...$ or $$...$$.
- For handwritten derivations, keep one line of working per line.
- Describe any diagram in one bracketed line, e.g. [Diagram: free-body diagram of a block on an incline with mg, N and friction].
Output only the transcription.`;

export async function transcribeImage(cfg: ProviderConfig, dataUrl: string, signal?: AbortSignal): Promise<string> {
  return chat(
    cfg,
    [{ role: "user", content: [{ type: "text", text: TRANSCRIBE_PROMPT }, { type: "image_url", image_url: { url: dataUrl } }] }],
    { vision: true, signal, temperature: 0 },
  );
}

export function toDataUrl(bytes: Uint8Array, mime: string): string {
  return `data:${mime};base64,${toBase64(bytes)}`;
}

const MIN_PAGE_TEXT = 40;
const letterCount = (t: string) => t.replace(/\s/g, "").length;

/**
 * Pages that may be pictures of text. A scan often has a printed footer or a
 * library stamp as real text: a few words, much the same on every page. Those
 * count only when the page really is one large picture (`sure` is false).
 */
export function maybeScanned(texts: string[]): { page: number; sure: boolean }[] {
  const same = (t: string) => t.replace(/\d+/g, "#").replace(/\s+/g, " ").trim();
  const seen = new Map<string, number>();
  for (const t of texts) seen.set(same(t), (seen.get(same(t)) ?? 0) + 1);
  return texts.flatMap((t, page): { page: number; sure: boolean }[] => {
    const n = letterCount(t);
    if (n < MIN_PAGE_TEXT) return [{ page, sure: true }];
    return n < 150 || (n < 400 && seen.get(same(t))! > 1) ? [{ page, sure: false }] : [];
  });
}
/** About 100 dots per inch on a page of A5. */
const PAGE_PIXELS = 480_000;

/** Scanned PDF pages carry no text layer; read their page image instead. */
async function fillScannedPages(cfg: ProviderConfig, data: Uint8Array, segs: Segment[], progress: Progress): Promise<Segment[]> {
  const candidates = maybeScanned(segs.map((s) => s.text));
  if (candidates.length === 0) return segs;
  const { getDocumentProxy, extractImages } = await import("unpdf");
  const pdf = await getDocumentProxy(data.slice());
  const out = [...segs];
  const unread: number[] = [];
  let done = 0;
  for (const { page, sure } of candidates) {
    done++;
    try {
      const imgs = await extractImages(pdf, page + 1, { format: "png" });
      const biggest = imgs.sort((a, b) => b.width * b.height - a.width * a.height)[0];
      if (!biggest || (!sure && biggest.width * biggest.height < PAGE_PIXELS)) continue;
      progress(`Reading scanned page ${page + 1} (${done}/${candidates.length}) with the vision model…`);
      out[page] = { locator: out[page].locator, text: await transcribeImage(cfg, toDataUrl(biggest.data, "image/png")) };
    } catch (e) {
      if (cancelSignal(cfg)?.aborted) throw e;
      unread.push(page + 1);
      progress(`Could not read page ${page + 1}: ${(e as Error).message}`);
    }
  }
  if (unread.length) progress(`Not in your material: page${unread.length > 1 ? "s" : ""} ${unread.join(", ")}. Remove the file and add it again to try once more.`);
  return out;
}

export async function ingestFile(
  db: DatabaseSync,
  cfg: ProviderConfig,
  setId: string,
  file: { name: string; type: string; bytes: Uint8Array },
  progress: Progress = () => {},
): Promise<Source & { chunks: number }> {
  const kind = detectKind(file.name, file.type);
  if (!kind) throw new Error(`${file.name}: unsupported file type. Use PDF, PPTX, DOCX, images, text, or an audio or video recording.`);

  let segments: Segment[];
  if (kind === "audio") {
    progress(`Transcribing ${file.name} on this computer…`);
    let last = -1;
    segments = await transcribeRecording(file.name, file.bytes, (f) => {
      const pct = Math.floor(f * 100);
      if (pct >= last + 5) {
        last = pct;
        progress(`Transcribing ${file.name}: ${pct}%`);
      }
    }, cancelSignal(cfg));
  } else if (kind === "image") {
    progress(`Reading ${file.name} with the vision model…`);
    const mime = file.type || `image/${file.name.split(".").pop()?.toLowerCase().replace("jpg", "jpeg")}`;
    segments = [{ locator: "image", text: await transcribeImage(cfg, toDataUrl(file.bytes, mime)) }];
  } else {
    progress(`Extracting text from ${file.name}…`);
    segments = await extract(kind, file.bytes);
    if (kind === "pdf") segments = await fillScannedPages(cfg, file.bytes, segments, progress);
  }

  const chunks = chunkSegments(segments);
  if (chunks.length === 0) throw new Error(`${file.name}: no readable text found.`);
  progress(`Indexing ${chunks.length} passages from ${file.name}…`);
  const src = addSource(db, setId, kind, file.name, chunks);
  keepFile(db, setId, src.id, file.name, file.bytes);
  return { ...src, chunks: chunks.length };
}

/** Add already-extracted sections (web pages, transcripts). */
export function ingestSegments(db: DatabaseSync, setId: string, kind: string, name: string, segments: Segment[]) {
  const chunks = chunkSegments(segments);
  if (chunks.length === 0) throw new Error(`${name}: no readable text found.`);
  return { ...addSource(db, setId, kind, name, chunks), chunks: chunks.length };
}

export function ingestText(db: DatabaseSync, setId: string, title: string, text: string) {
  const chunks = chunkSegments(extractPlainText(text));
  if (chunks.length === 0) throw new Error("The pasted text is empty.");
  return { ...addSource(db, setId, "text", title, chunks), chunks: chunks.length };
}
