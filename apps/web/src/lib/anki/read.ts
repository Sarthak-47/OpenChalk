import { decompress } from "fzstd";
import JSZip from "jszip";
import { State, type Card } from "ts-fsrs";
import { picturesIn, withPictures } from "../pictures";
import { newCard } from "../srs/scheduler";
import { MAX_CARDS } from "../import";
import type { Box } from "../occlusion-shared";
import { readInside } from "./file";
import { cloze, codeFor, fill, hidden, toText, type Fields } from "./template";
import type { FromAnki, Inside, Picture } from "./types";

/**
 * Reads an Anki package (.apkg, .colpkg): the old format with JSON inside, and
 * the one since Anki 2.1.50, which is compressed and keeps note types in tables.
 */

/* ---------- protocol buffers, as far as they are needed ---------- */

type Value = number | Uint8Array;
/** The fields of a message: number -> values. */
function message(b: Uint8Array): Map<number, Value[]> {
  const out = new Map<number, Value[]>();
  let i = 0;
  const varint = () => {
    let n = 0, at = 1;
    for (; i < b.length; at *= 128) {
      const x = b[i++];
      n += (x & 127) * at;
      if (x < 128) break;
    }
    return n;
  };
  while (i < b.length) {
    const key = varint(), wire = key & 7, field = Math.floor(key / 8);
    let v: Value;
    if (wire === 0) v = varint();
    else if (wire === 2) {
      const n = varint();
      v = b.subarray(i, i + n);
      i += n;
    } else if (wire === 5 || wire === 1) {
      v = b.subarray(i, i + (wire === 5 ? 4 : 8));
      i += wire === 5 ? 4 : 8;
    } else break;
    out.set(field, [...(out.get(field) ?? []), v]);
  }
  return out;
}
const utf8 = new TextDecoder();
const str = (v: Value | undefined) => (v instanceof Uint8Array ? utf8.decode(v) : "");

/* ---------- what is inside ---------- */

interface NoteType {
  cloze: boolean;
  fields: string[];
  templates: { front: string; back: string }[];
}
interface Collection {
  /** Day 0 of the schedule, in seconds. */
  start: number;
  types: Map<string, NoteType>;
  decks: Map<string, string>;
  rows: Record<string, unknown>[];
}

/**
 * The new format sorts names by an order that only Anki's own SQLite knows, and others refuse
 * to open those tables. It is renamed to one they all know; nothing here relies on the order.
 */
export function readable(file: Uint8Array): Uint8Array {
  const was = new TextEncoder().encode("COLLATE unicase"), now = new TextEncoder().encode("COLLATE nocase ");
  for (let at = file.indexOf(was[0]); at >= 0; at = file.indexOf(was[0], at + 1)) if (was.every((b, i) => file[at + i] === b)) file.set(now, at);
  return file;
}

export function collection(db: Inside): Collection {
  const all = (sql: string) => db.prepare(sql).all();
  const tables = new Set(all("SELECT name FROM sqlite_master WHERE type = 'table'").map((r) => String(r.name)));
  const types = new Map<string, NoteType>(), decks = new Map<string, string>();
  // Ids are larger than some readers keep exactly, so they stay text.
  if (tables.has("notetypes")) {
    for (const t of all("SELECT CAST(id AS TEXT) id, config FROM notetypes")) types.set(String(t.id), { cloze: message(t.config as Uint8Array).get(1)?.[0] === 1, fields: [], templates: [] });
    for (const f of all("SELECT CAST(ntid AS TEXT) id, ord, name FROM fields")) { const t = types.get(String(f.id)); if (t) t.fields[Number(f.ord)] = String(f.name); }
    for (const f of all("SELECT CAST(ntid AS TEXT) id, ord, config FROM templates")) {
      const t = types.get(String(f.id)), m = message(f.config as Uint8Array);
      if (t) t.templates[Number(f.ord)] = { front: str(m.get(1)?.[0]), back: str(m.get(2)?.[0]) };
    }
    // The levels of a deck are parted by this character here, and by :: in the old format.
    for (const d of all("SELECT CAST(id AS TEXT) id, name FROM decks")) decks.set(String(d.id), String(d.name).split("\u001f").join("::"));
  } else {
    const col = all("SELECT models, decks FROM col")[0];
    type Model = { type: number; flds: { name: string; ord: number }[]; tmpls: { ord: number; qfmt: string; afmt: string }[] };
    for (const [id, m] of Object.entries(JSON.parse(String(col.models)) as Record<string, Model>)) {
      const byOrd = <T extends { ord: number }>(l: T[]) => [...l].sort((a, b) => a.ord - b.ord);
      types.set(id, { cloze: m.type === 1, fields: byOrd(m.flds).map((f) => f.name), templates: byOrd(m.tmpls).map((t) => ({ front: t.qfmt, back: t.afmt })) });
    }
    for (const [id, d] of Object.entries(JSON.parse(String(col.decks)) as Record<string, { name: string }>)) decks.set(id, d.name);
  }
  return {
    start: Number(all("SELECT crt FROM col")[0].crt),
    types,
    decks,
    rows: all(`SELECT CAST(n.mid AS TEXT) mid, n.tags, n.flds, CAST(CASE WHEN c.odid THEN c.odid ELSE c.did END AS TEXT) did, c.ord, c.type, c.queue,
      CASE WHEN c.odid AND c.odue THEN c.odue ELSE c.due END due, c.ivl, c.factor, c.reps, c.lapses, c.data FROM cards c JOIN notes n ON n.id = c.nid ORDER BY n.id, c.ord`),
  };
}

const DAY = 86_400_000;
/** Anki's schedule as ours: both are FSRS. Cards from before FSRS get a fair guess from their interval and ease. */
function progress(r: Record<string, unknown>, start: number, now: Date): Card | undefined {
  const type = Number(r.type), reps = Number(r.reps), due = Number(r.due), ivl = Number(r.ivl);
  if (!type || (!reps && ivl <= 0)) return undefined;
  let kept: { s?: number; d?: number; lrt?: number } = {};
  try {
    kept = JSON.parse(String(r.data) || "{}");
  } catch {
    /* none kept */
  }
  const days = ivl > 0 ? ivl : 0; // below zero it counts seconds
  const at = due > 1e9 ? due * 1000 : (start + due * 86_400) * 1000;
  if (!Number.isFinite(at) || Math.abs(at - now.getTime()) > 100 * 365 * DAY) return undefined;
  const ease = Number(r.factor) / 1000;
  const last = kept.lrt ? kept.lrt * 1000 : at - Math.max(days * DAY, 60_000);
  return {
    ...newCard(now),
    due: new Date(at),
    last_review: new Date(Math.min(last, now.getTime())),
    stability: Math.max(0.1, kept.s ?? (days || 0.5)),
    difficulty: Math.min(10, Math.max(1, kept.d ?? (ease ? 5 - (ease - 2.5) / 0.3 : 5))),
    scheduled_days: days,
    reps: Math.max(1, reps),
    lapses: Number(r.lapses),
    state: type === 2 ? State.Review : type === 3 ? State.Relearning : State.Learning,
  };
}

/** The covers of an image occlusion note, by their number. Several with one number become one that holds them all. */
function covers(text: string): Map<number, Box> {
  const out = new Map<number, Box>();
  for (const [, n, shape, rest] of text.matchAll(/\{\{c(\d+)::image-occlusion:(\w+)((?::[^:}]*)*)\}\}/g)) {
    const p = Object.fromEntries(rest.split(":").filter(Boolean).map((x) => x.split("="))) as Record<string, string>;
    let box: Box;
    if (shape === "polygon") {
      const pts = (p.points ?? "").trim().split(/\s+/).map((x) => x.split(",").map(Number));
      const xs = pts.map((q) => q[0]), ys = pts.map((q) => q[1]);
      box = { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
    } else {
      const [x, y] = [Number(p.left), Number(p.top)];
      box = shape === "ellipse" ? { x, y, w: 2 * Number(p.rx), h: 2 * Number(p.ry) } : { x, y, w: Number(p.width), h: Number(p.height) };
    }
    if (shape === "text" || !Object.values(box).every(Number.isFinite)) continue;
    const was = out.get(Number(n));
    const x1 = Math.max(0, Math.min(box.x, was?.x ?? 1)), y1 = Math.max(0, Math.min(box.y, was?.y ?? 1));
    const x2 = Math.min(1, Math.max(box.x + box.w, was ? was.x + was.w : 0)), y2 = Math.min(1, Math.max(box.y + box.h, was ? was.y + was.h : 0));
    if (x2 > x1 && y2 > y1) out.set(Number(n), { x: x1, y: y1, w: x2 - x1, h: y2 - y1 });
  }
  return out;
}

/** A covered picture that OpenChalk itself wrote (see write.ts). */
function ownCovers(front: string): { title: string; image: string; boxes: Box[]; target: number } | null {
  const [title, rest] = front.split('<br><div class="covered">');
  const image = rest && picturesIn(toText(rest))[0];
  if (!image) return null;
  const all = [...rest.matchAll(/<div( class="asked")? style="left:([\d.]+)%;top:([\d.]+)%;width:([\d.]+)%;height:([\d.]+)%">/g)];
  const target = all.findIndex((m) => m[1]);
  if (target < 0 || all.length > 60) return null;
  return { title: toText(title), image, target, boxes: all.map((m) => ({ x: Number(m[2]) / 100, y: Number(m[3]) / 100, w: Number(m[4]) / 100, h: Number(m[5]) / 100 })) };
}

const MIME: [string, (b: Uint8Array) => boolean][] = [
  ["image/png", (b) => b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e],
  ["image/jpeg", (b) => b[0] === 0xff && b[1] === 0xd8],
  ["image/gif", (b) => utf8.decode(b.subarray(0, 4)) === "GIF8"],
  ["image/webp", (b) => utf8.decode(b.subarray(8, 12)) === "WEBP"],
];
const MAX_PICTURE = 10 * 1024 * 1024;
/** All pictures of one deck: with more, the subject would not fit in a file to share. */
const MAX_PICTURES = 150 * 1024 * 1024;
/** As long as one side of a card can be in a shared subject. */
const MAX_SIDE = 20_000;
const MAX_INSIDE = 1024 * 1024 * 1024;

/** "Networks" for Networks::Unit 1 and Networks::Unit 2. */
export function deckName(names: string[]): string {
  const paths = names.map((n) => n.split("::").map((p) => p.trim()));
  let n = 0;
  while (paths.length && paths.every((p) => p[n] && p[n] === paths[0][n])) n++;
  return (n ? paths[0][n - 1] : "").slice(0, 200).replace(/^Default$/, "") || "From Anki";
}

export const isPackage = (name: string) => /\.(apkg|colpkg)$/i.test(name);

export async function readPackage(bytes: Uint8Array, now = new Date()): Promise<FromAnki> {
  const zip = await JSZip.loadAsync(bytes).catch(() => null);
  const file = ["collection.anki21b", "collection.anki21", "collection.anki2"].map((n) => zip?.file(n)).find(Boolean);
  if (!zip || !file) throw new Error("This is not an Anki package, or it is damaged. Export the deck again in Anki.");
  const packed = file.name.endsWith("b");
  const plain = (b: Uint8Array) => {
    if (!packed) return b;
    const out = decompress(b);
    if (out.length > MAX_INSIDE) throw new Error("This package is too large to open here. Export the deck in parts.");
    return out;
  };
  const col = await readInside(readable(plain(await file.async("uint8array"))), collection).catch((e) => {
    console.error("Anki package:", e);
    throw new Error("This Anki package could not be read. Export the deck again in Anki.");
  });

  const leaf = (did: string) => (col.decks.get(did) ?? "").split("::").pop()!.trim();
  const inUse = new Set(col.rows.map((r) => String(r.did)));
  const topic = (r: Record<string, unknown>) => {
    if (inUse.size > 1) return leaf(String(r.did)) || undefined;
    const tag = String(r.tags).split(/\s+/).find((t) => t && !/^(leech|marked)$/i.test(t));
    return tag?.split("::").pop()!.replace(/_/g, " ");
  };

  const out: FromAnki = { name: deckName([...inUse].map((d) => col.decks.get(d) ?? "")), cards: [], pictures: new Map(), over: 0, suspended: 0, empty: 0, learned: 0, unseen: 0 };
  // Some decks are handed out with every card asleep, to be woken chapter by chapter.
  const asleep = col.rows.every((r) => Number(r.queue) === -1);
  for (const r of col.rows) {
    const type = col.types.get(String(r.mid));
    const t = type && (type.cloze ? type.templates[0] : type.templates[Number(r.ord)]);
    if (Number(r.queue) === -1 && !asleep) out.suspended++;
    else if (!type || !t) out.empty++;
    else if (out.cards.length >= MAX_CARDS) out.over++;
    else {
      const values = String(r.flds).split("\u001f");
      const fields: Fields = new Map(type.fields.map((f, i) => [f, values[i] ?? ""]));
      const fsrs = progress(r, col.start, now);
      const tag = topic(r)?.slice(0, 200);
      const gap = Number(r.ord) + 1;
      const shapes = type.cloze ? covers(values.join("\n")) : new Map<number, Box>();
      const own = values[0].includes('class="covered"') ? ownCovers(values[0]) : null;
      if (shapes.size) {
        const image = values.flatMap((v) => picturesIn(toText(v)))[0];
        if (!image || !shapes.has(gap)) { out.empty++; continue; }
        const numbers = [...shapes.keys()].sort((a, b) => a - b);
        const near = numbers.length > 60 ? [gap] : numbers;
        const words = (name: string) => toText(fields.get(name) ?? "");
        out.cards.push({ kind: "occlusion", front: words("Header") || leaf(String(r.did)) || "Picture", back: words("Back Extra") || "See the picture.", tag, occlusion: { image, boxes: near.map((n) => shapes.get(n)!), target: near.indexOf(gap) }, fsrs });
      } else if (own) {
        out.cards.push({ kind: "occlusion", front: own.title || "Picture", back: toText(values[1] ?? "") || "See the picture.", tag, occlusion: { image: own.image, boxes: own.boxes, target: own.target }, fsrs });
      } else {
        const side = { gap: type.cloze ? gap : undefined };
        const front = toText(fill(t.front, fields, { ...side, back: false }));
        let back = toText(fill(t.back, fields, { ...side, back: true }));
        if (type.cloze && !back) back = toText(hidden(values.join("\n"), gap));
        if (!front || !back || (type.cloze && cloze(values.join("\n"), { gap, back: false }) === cloze(values.join("\n"), { gap: 0, back: false }))) { out.empty++; continue; }
        out.cards.push({ kind: type.cloze ? "cloze" : "basic", front: front.slice(0, MAX_SIDE), back: back.slice(0, MAX_SIDE), tag, fsrs });
      }
    }
  }

  /* the pictures those cards use */
  const wanted = new Set(out.cards.flatMap((c) => (c.occlusion ? [c.occlusion.image] : [...picturesIn(c.front), ...picturesIn(c.back)])));
  const list = await zip.file("media")?.async("uint8array");
  const names = new Map<string, string>(); // what we call it -> its number in the package
  if (list?.length && packed) message(plain(list)).get(1)?.forEach((e, i) => names.set(codeFor(str(message(e as Uint8Array).get(1)?.[0])), String(i)));
  else if (list?.length) for (const [n, name] of Object.entries(JSON.parse(utf8.decode(list)) as Record<string, string>)) names.set(codeFor(name), n);
  let held = 0;
  for (const w of wanted) {
    const entry = names.has(w) && held < MAX_PICTURES ? zip.file(names.get(w)!) : null;
    if (!entry) { out.unseen++; continue; }
    const data = plain(await entry.async("uint8array"));
    const mime = MIME.find(([, is]) => is(data))?.[0];
    if (mime && data.length <= MAX_PICTURE) {
      held += data.length;
      out.pictures.set(w, { mime, data } satisfies Picture);
    } else out.unseen++;
  }
  // A picture that is missing, or of a kind a card cannot show, is named in words.
  const say = (s: string) => withPictures(s, (id, words) => (out.pictures.has(id) ? `![${words}](picture:${id})` : `(picture: ${decodeURIComponent(id)})`));
  const before = out.cards.length;
  out.cards = out.cards.filter((c) => !c.occlusion || out.pictures.has(c.occlusion.image)).map((c) => (c.occlusion ? c : { ...c, front: say(c.front), back: say(c.back) }));
  out.empty += before - out.cards.length;
  out.learned = out.cards.filter((c) => c.fsrs).length;
  return out;
}
