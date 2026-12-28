import type { DatabaseSync } from "node:sqlite";
import { listChats } from "./chats";
import { getArtifact, listSources, listStudySets, saveArtifact, sourceChunks } from "./db";
import type { Db } from "./db/types";

/** Lecture files a student can go through page by page: the pages as they look, and the words on each. */

export const DECK_KINDS = ["pdf", "pptx", "image"];
/** A larger file is still read; only its pages are not kept as pictures. */
const MAX_FILE = 20 * 1024 * 1024;
const MIME: Record<string, string> = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", pdf: "application/pdf" };

export const fileId = (srcId: string) => `file-${srcId}`;

/** Keep the file itself, so its pages can be shown as the lecturer made them. */
export function keepFile(db: DatabaseSync, setId: string, srcId: string, name: string, bytes: Uint8Array): void {
  const mime = MIME[name.toLowerCase().split(".").pop() ?? ""];
  if (!mime || bytes.length > MAX_FILE) return;
  db.prepare("INSERT INTO images (id, study_set_id, mime, data) VALUES (?, ?, ?, ?)").run(fileId(srcId), setId, mime, bytes);
}

/** After two copies are joined: files whose source was removed on one of them. */
export function dropLostFiles(db: Db): void {
  db.prepare("DELETE FROM images WHERE id LIKE 'file-%' AND substr(id, 6) NOT IN (SELECT id FROM sources)").run();
}

/** By its own name only: a chat about it may have been moved to another subject. */
export const getSource = (db: DatabaseSync, srcId: string) => (db.prepare("SELECT id, name, kind FROM sources WHERE id = ?").get(srcId) as { id: string; name: string; kind: string } | undefined) ?? null;

/** The words of each page or slide, by its number. */
export function pageTexts(chunks: { locator: string; text: string }[]): Record<number, string> {
  const out: Record<number, string> = {};
  for (const c of chunks) {
    const n = c.locator === "image" ? 1 : Number(/^(?:p\.|slide) (\d+)$/.exec(c.locator)?.[1] ?? 0);
    if (n) out[n] = out[n] ? `${out[n]}\n\n${c.text}` : c.text;
  }
  return out;
}

export interface Deck {
  setId: string;
  source: string;
  name: string;
  kind: string;
  /** Pages with words on them. */
  pages: number;
  /** The chat it was gone through in before. */
  thread: string | null;
  page: number;
}

export function decksOf(db: DatabaseSync, setId: string): Deck[] {
  const chats = listChats(db).filter((c) => c.setId === setId && c.type === "slide");
  return listSources(db, setId)
    .filter((s) => DECK_KINDS.includes(s.kind))
    .map((s) => {
      const chat = chats.find((c) => c.source === s.id);
      return { setId, source: s.id, name: s.name, kind: s.kind, pages: Object.keys(pageTexts(sourceChunks(db, s.id))).length, thread: chat?.thread ?? null, page: chat?.page ?? 1 };
    });
}

export const allDecks = (db: DatabaseSync) => listStudySets(db).map((s) => ({ id: s.id, title: s.title, decks: decksOf(db, s.id) }));

/** One thing the tutor says about a slide, and what it marks while saying it. */
export interface Point {
  text: string;
  quote?: string;
  mark?: "circle" | "underline";
  note?: string;
}
export interface SlideState {
  points: Record<number, Point[]>;
  /** The page each question was asked on, in order. */
  asked: number[];
}

export const loadSlides = (db: DatabaseSync, setId: string, thread: string): SlideState => ({ points: {}, asked: [], ...getArtifact<SlideState>(db, setId, `slide:${thread}`) });
export const saveSlides = (db: DatabaseSync, setId: string, thread: string, s: SlideState) => saveArtifact(db, setId, `slide:${thread}`, s);
