import JSZip from "jszip";
import { State } from "ts-fsrs";
import type { CardRow } from "../cards";
import { withPictures } from "../pictures";
import { makeInside } from "./file";
import type { Picture } from "./types";

/**
 * Writes an Anki package (.apkg) that File → Import, or a double click, opens.
 * The old format on purpose: every version of Anki on every device reads it.
 * Pictures and progress go along. Exported again, a card updates itself there.
 */

const SCHEMA = `
CREATE TABLE col (id integer PRIMARY KEY, crt integer NOT NULL, mod integer NOT NULL, scm integer NOT NULL, ver integer NOT NULL, dty integer NOT NULL, usn integer NOT NULL, ls integer NOT NULL, conf text NOT NULL, models text NOT NULL, decks text NOT NULL, dconf text NOT NULL, tags text NOT NULL);
CREATE TABLE notes (id integer PRIMARY KEY, guid text NOT NULL, mid integer NOT NULL, mod integer NOT NULL, usn integer NOT NULL, tags text NOT NULL, flds text NOT NULL, sfld integer NOT NULL, csum integer NOT NULL, flags integer NOT NULL, data text NOT NULL);
CREATE TABLE cards (id integer PRIMARY KEY, nid integer NOT NULL, did integer NOT NULL, ord integer NOT NULL, mod integer NOT NULL, usn integer NOT NULL, type integer NOT NULL, queue integer NOT NULL, due integer NOT NULL, ivl integer NOT NULL, factor integer NOT NULL, reps integer NOT NULL, lapses integer NOT NULL, left integer NOT NULL, odue integer NOT NULL, odid integer NOT NULL, flags integer NOT NULL, data text NOT NULL);
CREATE TABLE revlog (id integer PRIMARY KEY, cid integer NOT NULL, usn integer NOT NULL, ease integer NOT NULL, ivl integer NOT NULL, lastIvl integer NOT NULL, factor integer NOT NULL, time integer NOT NULL, type integer NOT NULL);
CREATE TABLE graves (usn integer NOT NULL, oid integer NOT NULL, type integer NOT NULL);
CREATE INDEX ix_notes_usn ON notes (usn);
CREATE INDEX ix_cards_usn ON cards (usn);
CREATE INDEX ix_revlog_usn ON revlog (usn);
CREATE INDEX ix_cards_nid ON cards (nid);
CREATE INDEX ix_cards_sched ON cards (did, queue, due);
CREATE INDEX ix_revlog_cid ON revlog (cid);
CREATE INDEX ix_notes_csum ON notes (csum);`;

/** Ids of our own, the same in every export, so that Anki sees one note type and not a new one each time. */
const MODEL = 1798756200001;
const DAY = 86_400;

const CSS = `.card { font: 20px/1.5 system-ui, sans-serif; text-align: center; }
.card :is(ol, ul, pre) { display: inline-block; text-align: left; }
.source { font-size: 14px; opacity: 0.6; }
.covered { position: relative; display: inline-block; }
.covered img { display: block; }
.covered div { position: absolute; background: #f6d46b; border: 1px solid #8a6d12; box-sizing: border-box; }
.covered .asked { background: #e2604a; }`;

const model = (mod: number, deck: number) => ({
  id: MODEL,
  name: "OpenChalk",
  type: 0,
  mod,
  usn: -1,
  sortf: 0,
  did: deck,
  tmpls: [{ name: "Card 1", ord: 0, qfmt: "{{Front}}", afmt: "{{FrontSide}}\n\n<hr id=answer>\n\n{{Back}}{{#Source}}<p class=\"source\">{{Source}}</p>{{/Source}}", bqfmt: "", bafmt: "", did: null }],
  flds: ["Front", "Back", "Source"].map((name, ord) => ({ name, ord, sticky: false, rtl: false, font: "Arial", size: 20, media: [] })),
  css: CSS,
  latexPre: "\\documentclass[12pt]{article}\n\\special{papersize=3in,5in}\n\\usepackage{amssymb,amsmath}\n\\pagestyle{empty}\n\\setlength{\\parindent}{0in}\n\\begin{document}\n",
  latexPost: "\\end{document}",
  latexsvg: false,
  req: [[0, "any", [0]]],
  tags: [],
  vers: [],
});
const deckOf = (id: number, name: string, mod: number) => ({
  id, name, mod, usn: -1, desc: "", dyn: 0, conf: 1, collapsed: false, browserCollapsed: false, extendNew: 0, extendRev: 0,
  newToday: [0, 0], revToday: [0, 0], lrnToday: [0, 0], timeToday: [0, 0],
});
const OPTIONS = {
  1: {
    id: 1, mod: 0, name: "Default", usn: 0, maxTaken: 60, autoplay: true, timer: 0, replayq: true, dyn: false,
    new: { bury: false, delays: [1, 10], initialFactor: 2500, ints: [1, 4, 0], order: 1, perDay: 20 },
    rev: { bury: false, ease4: 1.3, ivlFct: 1, maxIvl: 36500, perDay: 200, hardFactor: 1.2 },
    lapse: { delays: [10], leechAction: 1, leechFails: 8, minInt: 1, mult: 0 },
  },
};

const escape = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
/** Our text as a web page: maths for Anki's MathJax, and the few marks that cards use. */
export function toHtml(text: string, src: (id: string) => string | undefined): string {
  const kept: string[] = [];
  const keep = (html: string) => `\uE020${kept.push(html) - 1}\uE021`;
  return escape(withPictures(text, (id) => {
    const name = src(id);
    return name ? keep(`<img src="${name}">`) : "";
  })
    .replace(/```\w*\n?([\s\S]*?)```/g, (_, c) => keep(`<pre>${escape(c.trimEnd())}</pre>`))
    .replace(/`([^`\n]+)`/g, (_, c) => keep(`<code>${escape(c)}</code>`))
    .replace(/\$\$([\s\S]+?)\$\$/g, (_, m) => keep(`\\[${escape(m.trim())}\\]`))
    .replace(/\$([^$\n]+?)\$/g, (_, m) => keep(`\\(${escape(m.trim())}\\)`)))
    .replace(/^\\(#{1,6}\s)|^(\d{4,})\\\./gm, (_, h, n) => h ?? `${n}.`)
    .replace(/\*\*([^*\n]+)\*\*/g, "<b>$1</b>")
    .replace(/\n/g, "<br>")
    .replace(/\uE020(\d+)\uE021/g, (_, i) => kept[Number(i)]);
}

/** Anki finds doubles by these: the start of a SHA-1 of the first field, without its markup. */
async function checksum(field: string): Promise<number> {
  const plain = field.replace(/<img\b[^>]*?src="([^"]*)"[^>]*>/gi, " $1 ").replace(/<[^>]*>/g, "");
  const h = new Uint8Array(await crypto.subtle.digest("SHA-1", new TextEncoder().encode(plain)));
  return h[0] * 2 ** 24 + h[1] * 2 ** 16 + h[2] * 2 ** 8 + h[3];
}

const KIND: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/gif": "gif" };
const percent = (n: number) => `${Math.round(n * 10_000) / 100}%`;

export async function writePackage(cards: CardRow[], deck: string, picture: (id: string) => Picture | null, now = new Date()): Promise<Uint8Array> {
  const zip = new JSZip();
  const files = new Map<string, string>();
  const media: Record<string, string> = {};
  const src = (id: string) => {
    if (!files.has(id)) {
      const p = picture(id);
      if (!p || !KIND[p.mime]) return undefined;
      const n = files.size, name = `openchalk-${id}.${KIND[p.mime]}`;
      files.set(id, name);
      media[n] = name;
      zip.file(String(n), p.data);
    }
    return files.get(id);
  };

  const secs = Math.floor(now.getTime() / 1000);
  const start = new Date(now);
  start.setHours(4, 0, 0, 0); // Anki's day begins at 4
  if (start > now) start.setDate(start.getDate() - 1);
  // Day 0 lies before the longest wait, so that an overdue card has a day of its own too.
  const first = Math.floor(start.getTime() / 1000) - 3650 * DAY;
  const deckId = now.getTime() * 10 + 1;
  const made = await Promise.all(cards.map(async (c, i) => {
    let front = toHtml(c.front, src);
    if (c.occlusion) {
      const name = src(c.occlusion.image);
      if (!name) return null;
      const covers = c.occlusion.boxes.map((b, n) => `<div${n === c.occlusion!.target ? ' class="asked"' : ""} style="left:${percent(b.x)};top:${percent(b.y)};width:${percent(b.w)};height:${percent(b.h)}"></div>`).join("");
      front = `${front}<br><div class="covered"><img src="${name}">${covers}</div>`;
    }
    const back = c.steps?.length ? `<ol>${c.steps.map((s) => `<li>${toHtml(s, src)}</li>`).join("")}</ol>` : toHtml(c.back, src);
    const from = c.citation ? escape(`${c.citation.source} ${c.citation.locator}`.trim()) : "";
    const tag = (c.tag ?? "").trim().replace(/\s+/g, "_");
    return { c, id: now.getTime() + i, front, flds: [front, back, from].join("\u001f"), tags: tag ? ` ${tag} ` : "", csum: await checksum(front) };
  }));

  const collection = await makeInside((db) => {
    for (const s of SCHEMA.trim().split(";\n")) db.exec(s);
    const conf = { activeDecks: [1], curDeck: 1, newSpread: 0, collapseTime: 1200, timeLim: 0, estTimes: true, dueCounts: true, curModel: String(MODEL), nextPos: made.length + 1, sortType: "noteFld", sortBackwards: false, addToCur: true };
    const decks = { 1: deckOf(1, "Default", 0), [deckId]: deckOf(deckId, deck.replace(/"/g, "'"), secs) };
    db.prepare("INSERT INTO col VALUES (1, ?, ?, ?, 11, 0, 0, 0, ?, ?, ?, ?, '{}')").run(first, now.getTime(), now.getTime(), JSON.stringify(conf), JSON.stringify({ [MODEL]: model(secs, deckId) }), JSON.stringify(decks), JSON.stringify(OPTIONS));
    const note = db.prepare("INSERT INTO notes VALUES (?, ?, ?, ?, -1, ?, ?, ?, ?, 0, '')");
    const card = db.prepare("INSERT INTO cards VALUES (?, ?, ?, 0, ?, -1, ?, ?, ?, ?, ?, ?, ?, 0, 0, 0, 0, ?)");
    made.forEach((m, i) => {
      if (!m) return;
      note.run(m.id, `oc${m.c.id.replace(/-/g, "")}`, MODEL, secs, m.tags, m.flds, m.front, m.csum);
      const f = m.c.fsrs, due = f.due.getTime() / 1000;
      // Learning is done within minutes or hours, so Anki may start those cards over as reviews of one day.
      const learned = f.state !== State.New && f.reps > 0;
      const ivl = learned ? Math.max(1, Math.round(f.scheduled_days)) : 0;
      const data = learned ? JSON.stringify({ s: Number(f.stability.toFixed(4)), d: Number(f.difficulty.toFixed(3)), dr: 0.9, ...(f.last_review && { lrt: Math.floor(f.last_review.getTime() / 1000) }) }) : "{}";
      // Hard cards get a low ease, for those who use Anki without FSRS.
      const ease = learned ? Math.round(Math.min(3000, Math.max(1300, 2500 - (f.difficulty - 5) * 300))) : 0;
      card.run(m.id, m.id, deckId, secs, learned ? 2 : 0, learned ? 2 : 0, learned ? Math.max(0, Math.floor((due - first) / DAY)) : i + 1, ivl, ease, learned ? f.reps : 0, learned ? f.lapses : 0, data);
    });
  });
  zip.file("collection.anki2", collection);
  zip.file("media", JSON.stringify(media));
  return zip.generateAsync({ type: "uint8array", compression: "DEFLATE" });
}
