import { fetchLink } from "./address";
import type { Segment } from "./chunk";
import { youtubeId } from "./youtube";

export { youtubeId };

/**
 * Web pages and YouTube videos as sources. The student gives the link; we
 * fetch only that page (and, for YouTube, its caption track).
 */

const MAX_PAGE_BYTES = 8 * 1024 * 1024;
const UA = "Mozilla/5.0 (compatible; OpenChalk/0.2; +https://github.com/Sarthak-47/OpenChalk)";

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ndash: "–", mdash: "—", hellip: "…", deg: "°", times: "×", minus: "−", micro: "µ", ohm: "Ω", Omega: "Ω" };

export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === "#") {
      const code = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : m;
    }
    return ENTITIES[e] ?? m;
  }).replace(/\u2126/g, "Ω"); // the Ohm sign, which looks the same but is a different character
}

/**
 * Give every block, such as <math>…</math>, to `put`. Written out rather than
 * as one pattern: on a page with thousands of tags that are never closed, the
 * pattern would look through the rest of the page for each of them.
 */
function eachBlock(html: string, names: string, put: (block: string) => string): string {
  const open = new RegExp(`<(${names})\\b`, "gi");
  const never = new Set<string>();
  let out = "";
  let from = 0;
  for (let m = open.exec(html); m; m = open.exec(html)) {
    const name = m[1].toLowerCase();
    if (never.has(name)) continue;
    const close = new RegExp(`</${name}>`, "gi");
    close.lastIndex = m.index;
    if (!close.test(html)) {
      never.add(name);
      continue;
    }
    out += html.slice(from, m.index) + put(html.slice(m.index, close.lastIndex));
    from = open.lastIndex = close.lastIndex;
  }
  return out + html.slice(from);
}

/** Comments, and one that is never closed hides the rest, as in a browser. */
function withoutComments(html: string): string {
  let out = "";
  let from = 0;
  for (let at = html.indexOf("<!--"); at >= 0; at = html.indexOf("<!--", from)) {
    out += html.slice(from, at);
    const end = html.indexOf("-->", at + 4);
    if (end < 0) return out;
    from = end + 3;
  }
  return out + html.slice(from);
}

/** Marks a heading; it cannot be in a page that was read as text. */
const CUT = "\u0000";

/** Turn an HTML page into readable sections, split at headings. */
export function htmlToSegments(html: string): { title: string; segments: Segment[] } {
  let title = "";
  let body = eachBlock(withoutComments(html.replaceAll(CUT, "")), "script|style|noscript|svg|nav|footer|header|aside|form|iframe|template|title", (b) => {
    if (/^<title/i.test(b)) title ||= decodeEntities(toText(b)).replace(/\s+/g, " ").trim();
    return "";
  });
  // Prefer the main content when the page marks it.
  let main = "";
  eachBlock(body, "article|main", (b) => ((main ||= b), ""));
  if (main.length > 500) body = main;
  // Keep maths as TeX where the page includes it (Wikipedia, MathJax, KaTeX).
  body = eachBlock(body, "math", (m) => {
    const tex = /<annotation[^>]*encoding="application\/x-tex"[^>]*>([\s\S]*?)<\/annotation>/i.exec(m)?.[1] ?? texFromDataMw(m);
    return tex ? ` $${decodeEntities(tex).replace(/^\{\\displaystyle\s*([\s\S]*)\}$/, "$1").trim()}$ ` : " ";
  });
  // Rendered fallback images of maths and MathJax previews are duplicates.
  body = body.replace(/<(img|span)\b[^>]*class="[^"]*(mwe-math-fallback|MathJax_Preview)[^"]*"[^>]*>(<\/span>)?/gi, "");

  const segments: Segment[] = [];
  let heading = "Introduction";
  const parts = eachBlock(body, "h[1-4]", (h) => CUT + h + CUT).split(CUT);
  for (const [i, part] of parts.entries()) {
    if (i % 2) {
      heading = toText(part).replace(/\[edit\]/gi, "").replace(/\s+/g, " ").trim() || heading;
      continue;
    }
    if (SKIP_SECTIONS.test(heading)) continue;
    const text = toText(part).replace(/\[edit\]/gi, "").replace(/Retrieved from "[^"]*"/g, "").trim();
    if (text.length >= 40) segments.push({ locator: `§ ${heading.slice(0, 80)}`, text: heading !== "Introduction" ? `${heading}\n${text}` : text });
  }
  return { title, segments };
}

/** Wikipedia's newer HTML keeps the TeX in the math tag's data-mw JSON. */
function texFromDataMw(mathTag: string): string | undefined {
  const raw = /data-mw='([^']*)'/.exec(mathTag)?.[1] ?? /data-mw="([^"]*)"/.exec(mathTag)?.[1];
  if (!raw) return undefined;
  try {
    const mw = JSON.parse(decodeEntities(raw)) as { body?: { extsrc?: string } };
    return mw.body?.extsrc;
  } catch {
    return undefined;
  }
}

const SKIP_SECTIONS = /^(references|notes|citations|sources|bibliography|further reading|external links|see also|footnotes)$/i;

/** Matches a whole tag, even when attribute values contain ">" (as in Wikipedia's data-mw). */
const TAG = /<(?:[^<>"']|"[^"]*"|'[^']*')*>/g;

function toText(html: string): string {
  return decodeEntities(
    html
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<li\b[^>]*>/gi, "\n• ")
      .replace(/<\/(p|div|li|tr|h\d|pre|blockquote|section|table)>/gi, "\n")
      .replace(/<(td|th)\b[^>]*>/gi, " | ")
      .replace(TAG, ""),
  )
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s*\n+/g, "\n\n");
}

/** Group caption lines into ~1-minute passages with mm:ss locators. */
export function captionsToSegments(lines: { start: number; text: string }[]): Segment[] {
  const out: Segment[] = [];
  let buf: string[] = [];
  let from = 0;
  const stamp = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
  for (const l of lines) {
    if (buf.length === 0) from = l.start;
    buf.push(l.text.replace(/\s+/g, " ").trim());
    if (l.start - from >= 60) {
      out.push({ locator: `at ${stamp(from)}`, text: buf.join(" ") });
      buf = [];
    }
  }
  if (buf.length) out.push({ locator: `at ${stamp(from)}`, text: buf.join(" ") });
  return out.filter((s) => s.text.trim());
}

const seconds = (stamp: string) => stamp.split(":").reduce((t, p) => t * 60 + Number(p), 0);

/**
 * A transcript copied from YouTube's own panel: a time, then what is said,
 * on the same line or the next. Null when the text is something else.
 */
export function transcriptToSegments(text: string): Segment[] | null {
  const said: { start: number; text: string }[] = [];
  let rest = 0;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    // Screen-reader words such as "1 minute, 5 seconds" are copied along with the time.
    const m = /^\(?\[?((?:\d{1,2}:)?\d{1,3}:\d{2})\]?\)?(?:\s*(?:\d+ (?:hours?|minutes?|seconds?),? ?)+)?\s*(.*)$/.exec(line);
    if (m) said.push({ start: seconds(m[1]), text: m[2] });
    else if (said.length && !/^(?:\d+ (?:hours?|minutes?|seconds?),? ?)+$/.test(line)) said.at(-1)!.text = `${said.at(-1)!.text} ${line}`.trim();
    else rest++;
  }
  const inOrder = said.every((l, i) => i === 0 || l.start >= said[i - 1].start);
  if (said.length < 5 || !inOrder || rest > said.length) return null;
  return captionsToSegments(said.filter((l) => l.text));
}

function checkUrl(raw: string): URL {
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    throw new Error("That is not a valid link.");
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") throw new Error("Only http and https links can be added.");
  return u;
}

/** Stop after 30 seconds of waiting, or when the student leaves. */
const patience = (signal?: AbortSignal) => (signal ? AbortSignal.any([signal, AbortSignal.timeout(30_000)]) : AbortSignal.timeout(30_000));

/** Read a reply, but no more than `max` bytes of it. */
async function readUpTo(res: Response, max: number, message: string): Promise<Uint8Array> {
  if (Number(res.headers.get("content-length") ?? 0) > max) throw new Error(message);
  if (!res.body) return new Uint8Array(await res.arrayBuffer());
  const parts: Uint8Array[] = [];
  let size = 0;
  for await (const part of res.body as unknown as AsyncIterable<Uint8Array>) {
    size += part.byteLength;
    if (size > max) throw new Error(message); // leaving the loop cancels the download
    parts.push(part);
  }
  return new Uint8Array(await new Blob(parts as BlobPart[]).arrayBuffer());
}

async function fetchText(url: string, signal?: AbortSignal): Promise<{ text: string; type: string; finalUrl: string }> {
  const res = await fetchLink(url, { headers: { "user-agent": UA, "accept-language": "en" }, signal: patience(signal) });
  if (!res.ok) throw new Error(`The page answered ${res.status}.`);
  const buf = await readUpTo(res, MAX_PAGE_BYTES, "The page is too large.");
  return { text: new TextDecoder().decode(buf), type: res.headers.get("content-type") ?? "", finalUrl: res.url || url };
}

export interface FetchedSource {
  name: string;
  kind: "web" | "youtube";
  segments: Segment[];
  /** Raw bytes when the link points at a file (PDF etc.) rather than a page. */
  file?: { name: string; type: string; bytes: Uint8Array };
}

export async function fetchSource(raw: string, signal?: AbortSignal): Promise<FetchedSource> {
  const u = checkUrl(raw);
  const vid = youtubeId(u.href);
  if (vid) return fetchYoutube(vid, signal);

  const res = await fetchLink(u.href, { headers: { "user-agent": UA, "accept-language": "en" }, signal: patience(signal) }).catch((e: Error) => {
    throw e.name === "TimeoutError" ? new Error("The site did not answer in time.") : e;
  });
  if (!res.ok) throw new Error(`The page answered ${res.status}.`);
  const type = res.headers.get("content-type") ?? "";
  const bytes = await readUpTo(res, 200 * 1024 * 1024, "The file is larger than 200 MB.");
  if (!/html|xml|text\/plain/i.test(type) && bytes.byteLength > 0) {
    const name = decodeURIComponent(u.pathname.split("/").pop() || "download") || "download";
    return { name, kind: "web", segments: [], file: { name, type, bytes } };
  }
  const text = new TextDecoder().decode(bytes);
  if (/text\/plain/i.test(type)) return { name: u.hostname + u.pathname, kind: "web", segments: [{ locator: "page", text }] };
  const { title, segments } = htmlToSegments(text);
  if (segments.length === 0) throw new Error("No readable text found on that page (it may need JavaScript or a login).");
  return { name: title || u.hostname + u.pathname, kind: "web", segments };
}

const PASTE_TRANSCRIPT =
  "YouTube did not share this video's captions.";

async function fetchYoutube(id: string, signal?: AbortSignal): Promise<FetchedSource> {
  const page = await fetchText(`https://www.youtube.com/watch?v=${id}&hl=en`, signal);
  const title = decodeEntities(/<title>([\s\S]*?)<\/title>/i.exec(page.text)?.[1] ?? `YouTube ${id}`).replace(/ - YouTube$/, "").trim();
  const m = /"captionTracks":(\[[\s\S]*?\])/.exec(page.text);
  if (!m) throw new Error(PASTE_TRANSCRIPT);
  const tracks = JSON.parse(m[1]) as { baseUrl: string; languageCode: string; kind?: string }[];
  const track = tracks.find((t) => t.languageCode.startsWith("en") && t.kind !== "asr") ?? tracks.find((t) => t.languageCode.startsWith("en")) ?? tracks[0];
  const cap = await fetchText(`${track.baseUrl}&fmt=json3`, signal);
  // YouTube often refuses caption downloads that do not come from its own player.
  if (!cap.text.trim()) throw new Error(PASTE_TRANSCRIPT);
  const data = JSON.parse(cap.text) as { events?: { tStartMs?: number; segs?: { utf8: string }[] }[] };
  const lines = (data.events ?? [])
    .filter((e) => e.segs)
    .map((e) => ({ start: (e.tStartMs ?? 0) / 1000, text: e.segs!.map((s) => s.utf8).join("") }));
  const segments = captionsToSegments(lines);
  if (segments.length === 0) throw new Error("The captions for this video are empty.");
  return { name: title, kind: "youtube", segments };
}
