import JSZip from "jszip";
import type { Segment } from "./chunk";
import { decodeXml, withEquations } from "./omml";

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

const escapeXml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Text runs from a slide or notes XML part, one paragraph per <a:p>. */
function drawingMlText(xml: string): string {
  // Older programs get a picture of each equation instead; only one of the two is wanted.
  const plain = withEquations(xml.replace(/<mc:Fallback(?:\s[^>]*)?>[\s\S]*?<\/mc:Fallback>/g, ""), (t) => `<a:t>${escapeXml(t)}</a:t>`);
  return plain
    .split(/<a:p[ >]/)
    .slice(1)
    .map((p) => decodeXml([...p.matchAll(/<a:t(?:\s[^>]*)?>([^<]*)<\/a:t>|<a:br\b/g)].map((m) => m[1] ?? "\n").join("")))
    .filter((t) => t.trim())
    .join("\n");
}

/** Which file each link of an Office part leads to, by its id and kind. */
async function links(zip: JSZip, part: string): Promise<{ id: string; type: string; to: string }[]> {
  const at = part.lastIndexOf("/");
  const xml = await zip.file(`${part.slice(0, at)}/_rels/${part.slice(at + 1)}.rels`)?.async("string");
  return [...(xml ?? "").matchAll(/<Relationship\s([^>]*)>/g)].map(([, a]) => {
    const get = (k: string) => decodeXml(new RegExp(`\\b${k}\\s*=\\s*["']([^"']*)["']`).exec(a)?.[1] ?? "");
    const target = get("Target");
    const to: string[] = [];
    for (const x of (target.startsWith("/") ? target.slice(1) : `${part.slice(0, at)}/${target}`).split("/")) if (x === "..") to.pop(); else if (x !== ".") to.push(x);
    return { id: get("Id"), type: get("Type").split("/").at(-1)!, to: to.join("/") };
  });
}

/** The slides as they are shown. File numbers only say in which order they were made. */
async function slidesInOrder(zip: JSZip): Promise<string[]> {
  const deck = await zip.file("ppt/presentation.xml")?.async("string");
  const to = new Map((await links(zip, "ppt/presentation.xml")).map((l) => [l.id, l.to]));
  const shown = [...(deck ?? "").matchAll(/<p:sldId\s[^>]*\br:id\s*=\s*["']([^"']+)["']/g)].map((m) => to.get(m[1])).filter((f): f is string => Boolean(f && zip.file(f)));
  if (shown.length) return shown;
  const num = (n: string) => Number(/(\d+)\.xml$/.exec(n)?.[1] ?? 0);
  return Object.keys(zip.files).filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n)).sort((a, b) => num(a) - num(b));
}

export async function extractPptx(data: Uint8Array): Promise<Segment[]> {
  const zip = await JSZip.loadAsync(data);
  const out: Segment[] = [];
  for (const [i, name] of (await slidesInOrder(zip)).entries()) {
    const body = drawingMlText(await zip.file(name)!.async("string"));
    const notesFile = (await links(zip, name)).find((l) => l.type === "notesSlide")?.to;
    // The slide number is printed in the notes as well; it is not a note.
    const notes = notesFile && zip.file(notesFile) ? drawingMlText((await zip.file(notesFile)!.async("string")).replace(/<a:fld\s[\s\S]*?<\/a:fld>/g, "")) : "";
    const text = [body, notes && `Speaker notes:\n${notes}`].filter(Boolean).join("\n\n");
    if (text.trim()) out.push({ locator: `slide ${i + 1}`, text });
  }
  return out;
}

/** The same file with its equations written as text, which the Word reader would leave out. */
async function wordWithEquations(data: Uint8Array): Promise<Uint8Array> {
  const zip = await JSZip.loadAsync(data);
  let any = false;
  for (const name of Object.keys(zip.files).filter((n) => /^word\/(?:document|footnotes|endnotes)\d*\.xml$/.test(n))) {
    const xml = await zip.file(name)!.async("string");
    if (!xml.includes("<m:oMath")) continue;
    any = true;
    zip.file(name, withEquations(xml, (t) => `<w:r><w:t xml:space="preserve">${escapeXml(t)}</w:t></w:r>`));
  }
  return any ? zip.generateAsync({ type: "uint8array" }) : data;
}

export async function extractDocx(data: Uint8Array): Promise<Segment[]> {
  const mammoth = await import("mammoth");
  data = await wordWithEquations(data);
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
