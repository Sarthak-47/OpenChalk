import JSZip from "jszip";
import type { Segment } from "./chunk";

/**
 * Turn an uploaded file into located text segments.
 * Images are not read here: they need a vision model (see ingest/vision.ts).
 */

export type SourceKind = "pdf" | "pptx" | "docx" | "text" | "image" | "audio";

export const RECORDING_EXT = ["mp3", "m4a", "wav", "ogg", "oga", "opus", "flac", "aac", "wma", "mp4", "m4v", "mkv", "webm", "mov", "avi"];

export function detectKind(name: string, mime = ""): SourceKind | null {
  const ext = name.toLowerCase().split(".").pop() ?? "";
  if (ext === "pdf" || mime === "application/pdf") return "pdf";
  if (ext === "pptx") return "pptx";
  if (ext === "docx") return "docx";
  if (["txt", "md", "markdown", "tex", "csv"].includes(ext) || mime.startsWith("text/")) return "text";
  if (["png", "jpg", "jpeg", "webp", "gif"].includes(ext) || mime.startsWith("image/")) return "image";
  if (RECORDING_EXT.includes(ext) || mime.startsWith("audio/") || mime.startsWith("video/")) return "audio";
  return null;
}

export async function extractPdf(data: Uint8Array): Promise<Segment[]> {
  const { extractText, getDocumentProxy } = await import("unpdf");
  const pdf = await getDocumentProxy(data.slice()); // the reader takes its buffer over, and scans need it again
  const { text } = await extractText(pdf, { mergePages: false });
  return (text as string[]).map((t, i) => ({ locator: `p. ${i + 1}`, text: t }));
}

function decodeXml(s: string): string {
  return s
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

/** Text runs from a slide or notes XML part, one paragraph per <a:p>. */
function drawingMlText(xml: string): string {
  return xml
    .split(/<a:p[ >]/)
    .slice(1)
    .map((p) => decodeXml([...p.matchAll(/<a:t>([^<]*)<\/a:t>/g)].map((m) => m[1]).join("")))
    .filter(Boolean)
    .join("\n");
}

export async function extractPptx(data: Uint8Array): Promise<Segment[]> {
  const zip = await JSZip.loadAsync(data);
  const slideNum = (n: string) => Number(n.match(/(\d+)\.xml$/)?.[1] ?? 0);
  const slides = Object.keys(zip.files)
    .filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n))
    .sort((a, b) => slideNum(a) - slideNum(b));
  const out: Segment[] = [];
  for (const name of slides) {
    const n = slideNum(name);
    const body = drawingMlText(await zip.file(name)!.async("string"));
    const notesFile = zip.file(`ppt/notesSlides/notesSlide${n}.xml`);
    const notes = notesFile ? drawingMlText(await notesFile.async("string")) : "";
    const text = [body, notes && `Speaker notes:\n${notes}`].filter(Boolean).join("\n\n");
    if (text.trim()) out.push({ locator: `slide ${n}`, text });
  }
  return out;
}

export async function extractDocx(data: Uint8Array): Promise<Segment[]> {
  const mammoth = await import("mammoth");
  const { value } = await mammoth.extractRawText(typeof Buffer === "undefined" ? ({ arrayBuffer: data.slice().buffer } as unknown as { buffer: Buffer }) : { buffer: Buffer.from(data) });
  // Group paragraphs into numbered sections so citations stay findable.
  const paras = value.split(/\n+/).map((p) => p.trim()).filter(Boolean);
  const out: Segment[] = [];
  const per = 8;
  for (let i = 0; i < paras.length; i += per) {
    out.push({ locator: `¶ ${i + 1}–${Math.min(i + per, paras.length)}`, text: paras.slice(i, i + per).join("\n\n") });
  }
  return out;
}

export function extractPlainText(text: string): Segment[] {
  const paras = text.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
  const out: Segment[] = [];
  const per = 6;
  for (let i = 0; i < paras.length; i += per) {
    out.push({ locator: `¶ ${i + 1}–${Math.min(i + per, paras.length)}`, text: paras.slice(i, i + per).join("\n\n") });
  }
  return out;
}

export async function extract(kind: Exclude<SourceKind, "image" | "audio">, data: Uint8Array): Promise<Segment[]> {
  switch (kind) {
    case "pdf":
      return extractPdf(data);
    case "pptx":
      return extractPptx(data);
    case "docx":
      return extractDocx(data);
    case "text":
      return extractPlainText(new TextDecoder().decode(data));
  }
}
