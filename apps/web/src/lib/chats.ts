import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import { readable } from "./tutor/session";
import { transaction, type Db } from "./db/types";
import { getArtifact, saveArtifact, searchChunks } from "./db";
import { chatJson, type CallOpts, type ProviderConfig } from "./llm/providers";

/**
 * The chats in the menu. A chat is a thread of tutor messages and a small
 * record beside it (its name, its kind, whether it is pinned), kept as an
 * artifact so that backups and merging already know it. A thread from before
 * there were records is named after its first question.
 */

export type ChatType = "chat" | "slide" | "solve";
export const CHAT_TYPES = ["chat", "slide", "solve"] as const;

/** What is stored. A chat that was deleted or moved leaves a mark, so an older copy does not bring it back. */
export interface ChatRecord {
  title: string;
  type: ChatType;
  createdAt: string;
  pinned?: boolean;
  /** The first question, until it has been asked. */
  ask?: string;
  /** For slides: the file, and the page last looked at. */
  source?: string;
  page?: number;
  gone?: boolean;
  /** Where a moved chat went. */
  to?: string;
  as?: string;
}

export interface ChatInfo extends ChatRecord {
  setId: string;
  thread: string;
  /** Last used, in milliseconds. */
  at: number;
}

const kindOf = (thread: string) => `chat:${thread}`;
/** Everything else a thread keeps. */
const BESIDE = ["tutor", "summary", "work", "slide"];
const MAX_TITLE = 80;

const time = (t: string | null | undefined) => (t ? Date.parse(/Z$/.test(t) ? t : `${t.replace(" ", "T")}Z`) || 0 : 0);

/** A name for a chat from its first question. */
export function nameFrom(question: string): string {
  const line = question
    .replace(/^(?:teach me|quiz me on|show me|explain|please|can you|could you)[:,]?\s+/i, "")
    .replace(/\$\$?([^$]+)\$\$?/g, "$1")
    .replace(/[*_`#]/g, "")
    .split(/\n/)
    .map((l) => l.trim())
    .find(Boolean) ?? "";
  const short = line.length > 48 ? `${line.slice(0, 46).replace(/\s+\S*$/, "")}…` : line;
  return short ? short[0].toUpperCase() + short.slice(1) : "New chat";
}

/** The teach-back page and the podcast keep their own talks. */
const isChat = (thread: string) => !/^(teach|podcast)/.test(thread);

export function listChats(db: DatabaseSync): ChatInfo[] {
  const out = new Map<string, ChatInfo>();
  const gone = new Set<string>();
  for (const r of db.prepare("SELECT study_set_id AS s, kind, json, updated_at AS t FROM artifacts WHERE kind LIKE 'chat:%'").all() as { s: string; kind: string; json: string; t: string }[]) {
    const thread = r.kind.slice(5);
    const rec = JSON.parse(r.json) as ChatRecord;
    if (rec.gone) gone.add(`${r.s}/${thread}`);
    else out.set(`${r.s}/${thread}`, { ...rec, setId: r.s, thread, at: time(rec.createdAt) });
  }
  const threads = db
    .prepare(
      `SELECT study_set_id AS s, thread, MAX(created_at) AS t,
        (SELECT content FROM tutor_messages f WHERE f.study_set_id = m.study_set_id AND f.thread = m.thread AND f.role = 'user' ORDER BY f.id LIMIT 1) AS first
       FROM tutor_messages m GROUP BY 1, 2`,
    )
    .all() as { s: string; thread: string; t: string; first: string | null }[];
  for (const r of threads) {
    const key = `${r.s}/${r.thread}`;
    const known = out.get(key);
    if (known) known.at = Math.max(known.at, time(r.t));
    else if (!gone.has(key) && isChat(r.thread)) out.set(key, { title: nameFrom(readable(r.first ?? "")), type: "chat", createdAt: r.t, setId: r.s, thread: r.thread, at: time(r.t) });
  }
  return [...out.values()].sort((a, b) => Number(b.pinned ?? false) - Number(a.pinned ?? false) || b.at - a.at);
}

export function getChat(db: DatabaseSync, setId: string, thread: string): ChatInfo | null {
  const rec = getArtifact<ChatRecord>(db, setId, kindOf(thread));
  if (rec?.gone || !isChat(thread)) return null;
  if (rec) return { ...rec, setId, thread, at: time(rec.createdAt) };
  const first = db.prepare("SELECT content, created_at FROM tutor_messages WHERE study_set_id = ? AND thread = ? ORDER BY id LIMIT 1").get(setId, thread) as { content: string; created_at: string } | undefined;
  return first ? { title: nameFrom(readable(first.content)), type: "chat", createdAt: first.created_at, setId, thread, at: time(first.created_at) } : null;
}

/** Only what is stored: where it is and when it was used are worked out. */
const recordOf = (c: ChatInfo): ChatRecord => Object.fromEntries(Object.entries(c).filter(([k]) => !["setId", "thread", "at"].includes(k))) as unknown as ChatRecord;

const newThread = () => `c-${crypto.randomUUID().slice(0, 13)}`;

export function createChat(db: DatabaseSync, setId: string, c: { type: ChatType; title?: string; ask?: string; source?: string; page?: number }): ChatInfo {
  const thread = newThread();
  const rec: ChatRecord = {
    title: (c.title?.trim() || nameFrom(c.ask ?? "")).slice(0, MAX_TITLE),
    type: c.type,
    createdAt: new Date().toISOString(),
    ...(c.ask && { ask: c.ask }),
    ...(c.source && { source: c.source, page: c.page ?? 1 }),
  };
  saveArtifact(db, setId, kindOf(thread), rec);
  return { ...rec, setId, thread, at: Date.now() };
}

export function editChat(db: DatabaseSync, setId: string, thread: string, change: Partial<Pick<ChatRecord, "title" | "pinned" | "ask" | "page">>): ChatInfo | null {
  const c = getChat(db, setId, thread);
  if (!c) return null;
  const rec = recordOf(c);
  const next: ChatRecord = { ...rec, ...change, title: (change.title?.trim() || rec.title).slice(0, MAX_TITLE) };
  if (!next.ask) delete next.ask;
  saveArtifact(db, setId, kindOf(thread), next);
  return { ...c, ...next };
}

export function deleteChat(db: DatabaseSync, setId: string, thread: string): void {
  const c = getChat(db, setId, thread);
  if (!c) return;
  transaction(db, () => {
    db.prepare("DELETE FROM tutor_messages WHERE study_set_id = ? AND thread = ?").run(setId, thread);
    for (const k of BESIDE) db.prepare("DELETE FROM artifacts WHERE study_set_id = ? AND kind = ?").run(setId, `${k}:${thread}`);
    saveArtifact(db, setId, kindOf(thread), { title: "", type: c.type, createdAt: c.createdAt, gone: true } satisfies ChatRecord);
  });
}

/** To another subject. "main" was the name of one thread in every subject, so it gets a name of its own. */
export function moveChat(db: DatabaseSync, setId: string, thread: string, to: string): ChatInfo | null {
  const c = getChat(db, setId, thread);
  if (!c || to === setId) return c;
  const taken = Boolean(db.prepare("SELECT 1 FROM tutor_messages WHERE study_set_id = ? AND thread = ?").get(to, thread));
  const as = thread === "main" || taken ? newThread() : thread;
  transaction(db, () => {
    carry(db, setId, thread, to, as);
    saveArtifact(db, to, kindOf(as), recordOf(c));
    saveArtifact(db, setId, kindOf(thread), { title: "", type: c.type, createdAt: c.createdAt, gone: true, to, as } satisfies ChatRecord);
  });
  return getChat(db, to, as);
}

function carry(db: Db, from: string, thread: string, to: string, as: string): void {
  db.prepare("UPDATE tutor_messages SET study_set_id = ?, thread = ? WHERE study_set_id = ? AND thread = ?").run(to, as, from, thread);
  for (const k of BESIDE) {
    if (db.prepare("SELECT 1 FROM artifacts WHERE study_set_id = ? AND kind = ?").get(to, `${k}:${as}`)) continue;
    db.prepare("UPDATE artifacts SET study_set_id = ?, kind = ? WHERE study_set_id = ? AND kind = ?").run(to, `${k}:${as}`, from, `${k}:${thread}`);
  }
}

/** After two copies are joined: what was said in a chat that has since moved or gone follows it. */
export function settleChats(db: Db): void {
  const sets = new Set((db.prepare("SELECT id FROM study_sets").all() as { id: string }[]).map((r) => r.id));
  for (const r of db.prepare("SELECT study_set_id AS s, kind, json FROM artifacts WHERE kind LIKE 'chat:%'").all() as { s: string; kind: string; json: string }[]) {
    const rec = JSON.parse(r.json) as ChatRecord;
    if (!rec.gone) continue;
    const thread = r.kind.slice(5);
    if (rec.to && sets.has(rec.to)) carry(db, r.s, thread, rec.to, rec.as ?? thread);
    else if (!rec.to) db.prepare("DELETE FROM tutor_messages WHERE study_set_id = ? AND thread = ?").run(r.s, thread);
  }
}

/* ---------- which subject a question belongs to ---------- */

const COMMON = new Set(
  "the a an and or of to in on for with is are was were be been do does did how what why when where which who this that these those it its i my me we you your can could would should will explain show teach tell give find solve calculate work out help please about from by at as if not into than then there their them has have had more most between using use find".split(" "),
);
const wordsOf = (t: string) => [...new Set((t.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? []).filter((w) => !COMMON.has(w)))];
/** "beams" and "bending" should find "beam" and "bend". */
const stem = (w: string) => w.replace(/(?:ations?|ings?|ers?|ies|ed|es|s)$/, "").slice(0, 12);

/**
 * The subject whose name, chats and material share the most words with the
 * question. Rare words count for more, so "beam" decides and "load" does not.
 */
export function pickSubject(db: DatabaseSync, question: string): { id: string; sure: boolean } | null {
  const sets = db.prepare("SELECT id, title, COALESCE(subject, '') AS subject FROM study_sets ORDER BY created_at DESC, rowid DESC").all() as { id: string; title: string; subject: string }[];
  if (sets.length < 2) return sets[0] ? { id: sets[0].id, sure: true } : null;
  const words = wordsOf(question);
  const score = new Map(sets.map((s) => [s.id, 0]));
  const chats = listChats(db);
  /** Subjects whose name or material has a word of it. An earlier chat proves less: it may have been filed wrongly. */
  const known = new Set<string>();
  const names = new Map(sets.map((s) => [s.id, new Set(wordsOf(`${s.title} ${s.subject}`).map(stem))]));
  const asked = new Map(sets.map((s) => [s.id, new Set(chats.filter((c) => c.setId === s.id).flatMap((c) => wordsOf(c.title)).map(stem))]));
  for (const w of words) {
    const inMaterial = sets.filter((s) => searchChunks(db, s.id, w, 1).length > 0);
    for (const s of inMaterial) known.add(s.id);
    for (const s of inMaterial) score.set(s.id, score.get(s.id)! + (1 - (inMaterial.length - 1) / sets.length) * 2);
    for (const s of sets) {
      if (names.get(s.id)!.has(stem(w))) {
        known.add(s.id);
        score.set(s.id, score.get(s.id)! + 3);
      }
      if (asked.get(s.id)!.has(stem(w))) score.set(s.id, score.get(s.id)! + 1);
    }
  }
  const [best, points] = [...score].sort((a, b) => b[1] - a[1])[0];
  // Nothing in common with any subject: the one in use.
  return points > 0 ? { id: best, sure: known.has(best) } : { id: chats[0]?.setId ?? sets[0].id, sure: false };
}

/** For a question that shares no words with any subject: the AI knows that Carnot is thermodynamics. */
export async function fileQuestion(db: DatabaseSync, cfg: ProviderConfig, question: string, opts: CallOpts = {}): Promise<string | null> {
  const guess = pickSubject(db, question);
  if (!guess || guess.sure || !question.trim()) return guess?.id ?? null;
  const sets = db.prepare("SELECT id, title, COALESCE(subject, '') AS subject FROM study_sets ORDER BY created_at DESC, rowid DESC").all() as { id: string; title: string; subject: string }[];
  try {
    const { subject } = await chatJson(
      cfg,
      [
        { role: "system", content: "Say which of a student's subjects a question belongs to. Answer with its number, or 0 if it fits none of them." },
        { role: "user", content: `${sets.map((s, i) => `${i + 1}. ${s.title}${s.subject ? ` (${s.subject})` : ""}`).join("\n")}\n\nQuestion: ${question.slice(0, 1000)}` },
      ],
      z.object({ subject: z.number().int().min(0).max(sets.length) }),
      { think: false, temperature: 0, maxTokens: 40, ...opts },
    );
    return sets[subject - 1]?.id ?? guess.id;
  } catch {
    // No AI, or a slow one. The chat can be moved.
    return guess.id;
  }
}

/** The board colour of each subject, by the order they were made in. */
export const BOARDS = ["#1f3b34", "#25305e", "#5c2431", "#2f2d36", "#4a3420", "#1d4456"] as const;
export function boardOf(db: DatabaseSync, setId: string): string {
  const { n } = db.prepare("SELECT COUNT(*) AS n FROM study_sets WHERE rowid < (SELECT rowid FROM study_sets WHERE id = ?)").get(setId) as { n: number };
  return BOARDS[n % BOARDS.length];
}
