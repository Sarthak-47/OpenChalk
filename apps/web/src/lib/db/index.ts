import type { DatabaseSync } from "node:sqlite";
import { CHECK_ON_OPEN, connect, keepCopy, keepDaily, putBack, refreshDaily } from "./connect";
import { migrate } from "./migrate";
import { transaction } from "./types";
import { looksLikePaper } from "../exam-map";

/**
 * Local-first storage: one SQLite file holds a student's whole library.
 * Lives in ./data (git-ignored) unless OPENCHALK_DATA_DIR says otherwise.
 */

/** The first version of the library. Later changes are steps in migrate.ts. */
export const SCHEMA = `
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS study_sets (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  subject TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS sources (
  id TEXT PRIMARY KEY,
  study_set_id TEXT NOT NULL REFERENCES study_sets(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'ready',
  error TEXT,
  is_paper INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS chunks (
  id TEXT PRIMARY KEY,
  source_id TEXT NOT NULL REFERENCES sources(id) ON DELETE CASCADE,
  study_set_id TEXT NOT NULL REFERENCES study_sets(id) ON DELETE CASCADE,
  ord INTEGER NOT NULL,
  locator TEXT NOT NULL,
  text TEXT NOT NULL
);
CREATE VIRTUAL TABLE IF NOT EXISTS chunks_fts USING fts5(text, chunk_id UNINDEXED, study_set_id UNINDEXED);
CREATE TABLE IF NOT EXISTS artifacts (
  study_set_id TEXT NOT NULL REFERENCES study_sets(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  json TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (study_set_id, kind)
);
CREATE TABLE IF NOT EXISTS cards (
  id TEXT PRIMARY KEY,
  study_set_id TEXT NOT NULL REFERENCES study_sets(id) ON DELETE CASCADE,
  kind TEXT NOT NULL DEFAULT 'basic',
  front TEXT NOT NULL,
  back TEXT NOT NULL,
  steps TEXT,
  tag TEXT,
  citation TEXT,
  status TEXT NOT NULL DEFAULT 'suggested',
  origin TEXT NOT NULL DEFAULT 'generated',
  fsrs TEXT NOT NULL,
  due TEXT NOT NULL,
  occlusion TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS images (
  id TEXT PRIMARY KEY,
  study_set_id TEXT NOT NULL REFERENCES study_sets(id) ON DELETE CASCADE,
  mime TEXT NOT NULL,
  data BLOB NOT NULL
);
CREATE TABLE IF NOT EXISTS reviews (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  card_id TEXT NOT NULL REFERENCES cards(id) ON DELETE CASCADE,
  grade TEXT NOT NULL,
  reviewed_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS attempts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  study_set_id TEXT NOT NULL REFERENCES study_sets(id) ON DELETE CASCADE,
  activity TEXT NOT NULL,
  question TEXT NOT NULL,
  correct INTEGER NOT NULL,
  confidence INTEGER,
  score REAL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS tutor_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  study_set_id TEXT NOT NULL REFERENCES study_sets(id) ON DELETE CASCADE,
  thread TEXT NOT NULL,
  role TEXT NOT NULL,
  content TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
`;

/** The library file itself is broken: a disk fault, or another program wrote to it. */
export class DamagedLibrary extends Error {
  constructor() {
    super("Your library file is damaged.");
  }
}
const isDamage = (e: unknown) => /malformed|not a database|disk image/i.test((e as Error).message);

/** Reads the whole library once. */
export function checkWhole(db: DatabaseSync): void {
  const faults = () => db.prepare("PRAGMA quick_check(5)").all().map((r) => String(Object.values(r)[0])).filter((m) => m !== "ok");
  try {
    let found = faults();
    // The search index can be made again from the passages.
    if (found.length && found.every((m) => /fts/i.test(m))) {
      db.exec("INSERT INTO chunks_fts(chunks_fts) VALUES ('rebuild')");
      found = faults();
    }
    if (found.length) throw new DamagedLibrary();
  } catch (e) {
    throw isDamage(e) ? new DamagedLibrary() : e;
  }
}

/** Is there anything to lose? The second table is not there before the first update. */
export const isUsed = (db: DatabaseSync) => ["study_sets", "code_work", "drill_tries"].some((t) => db.prepare("SELECT 1 FROM sqlite_master WHERE name = ?").get(t) && db.prepare(`SELECT 1 FROM ${t} LIMIT 1`).get());

export function openDb(file?: string): DatabaseSync {
  const db = connect(file);
  try {
    db.exec("PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL;");
    if (CHECK_ON_OPEN) checkWhole(db); // before anything is written to it, or copied over a good copy
    db.exec(SCHEMA);
    migrate(db, undefined, () => {
      if (isUsed(db)) keepCopy(db, "before-update");
    });
    if (isUsed(db)) keepDaily(db);
    return db;
  } catch (e) {
    try { db.close(); } catch { /* it never opened */ }
    throw isDamage(e) ? new DamagedLibrary() : e;
  }
}

/** One connection per server process. The bundler may load this file more than once, so it is kept outside. */
interface Shared {
  db?: DatabaseSync;
  copiedAt: number;
  changes: number;
}
const here = globalThis as { openchalkLibrary?: Shared; openchalkLastCopy?: () => void };
const COPY_EVERY = 20 * 60_000;
const changesIn = (db: DatabaseSync) => Number(db.prepare("SELECT total_changes() AS n").get()!.n);

export function getDb(): DatabaseSync {
  const s = (here.openchalkLibrary ??= { copiedAt: Date.now(), changes: 0 });
  if (!s.db) {
    s.db = openDb();
    s.changes = changesIn(s.db);
    s.copiedAt = Date.now();
    // The Windows app calls this as it closes.
    here.openchalkLastCopy = () => copyNow(0);
  }
  copyNow(COPY_EVERY);
  return s.db;
}

/** Today's copy again, when there is new work and the last one is old enough. */
function copyNow(olderThan: number): void {
  const s = here.openchalkLibrary;
  if (!s?.db || Date.now() - s.copiedAt < olderThan) return;
  s.copiedAt = Date.now();
  const n = changesIn(s.db);
  if (n === s.changes || !isUsed(s.db)) return;
  s.changes = n;
  refreshDaily(s.db);
}

/** Go back to a copy. What was there is kept: whole in "copies", or beside the library when it is damaged. */
export function goBackTo(copy: string): void {
  const s = here.openchalkLibrary;
  if (s?.db) {
    try {
      checkWhole(s.db);
      if (isUsed(s.db)) keepCopy(s.db, "before-restore");
    } catch (e) {
      if (!(e instanceof DamagedLibrary)) throw e;
    }
    s.db.close();
    s.db = undefined;
  }
  putBack(copy);
  getDb();
}

const id = () => crypto.randomUUID();

/* ---------- settings ---------- */

export function getSetting<T>(db: DatabaseSync, key: string): T | null {
  const row = db.prepare("SELECT value FROM settings WHERE key = ?").get(key) as { value: string } | undefined;
  return row ? (JSON.parse(row.value) as T) : null;
}

export function setSetting(db: DatabaseSync, key: string, value: unknown): void {
  db.prepare("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(
    key,
    JSON.stringify(value),
  );
}

export function deleteSetting(db: DatabaseSync, key: string): void {
  db.prepare("DELETE FROM settings WHERE key = ?").run(key);
}

/* ---------- study sets ---------- */

export interface StudySet {
  id: string;
  title: string;
  subject: string | null;
  created_at: string;
}

export function createStudySet(db: DatabaseSync, title: string, subject: string | null = null): StudySet {
  const sid = id();
  db.prepare("INSERT INTO study_sets (id, title, subject) VALUES (?, ?, ?)").run(sid, title, subject);
  return getStudySet(db, sid)!;
}

export function getStudySet(db: DatabaseSync, sid: string): StudySet | null {
  return (db.prepare("SELECT * FROM study_sets WHERE id = ?").get(sid) as unknown as StudySet) ?? null;
}

export function listStudySets(db: DatabaseSync): StudySet[] {
  return db.prepare("SELECT * FROM study_sets ORDER BY created_at DESC, rowid DESC").all() as unknown as StudySet[];
}

export function deleteStudySet(db: DatabaseSync, sid: string): void {
  db.prepare("DELETE FROM chunks_fts WHERE study_set_id = ?").run(sid);
  db.prepare("DELETE FROM study_sets WHERE id = ?").run(sid);
}

/* ---------- sources and chunks ---------- */

export interface Source {
  id: string;
  study_set_id: string;
  kind: string;
  name: string;
  status: string;
  error: string | null;
  /** 1 for a past exam paper. */
  is_paper: number;
}

export interface ChunkRow {
  id: string;
  source_id: string;
  locator: string;
  text: string;
  source_name?: string;
}

export function addSource(
  db: DatabaseSync,
  setId: string,
  kind: string,
  name: string,
  chunks: { locator: string; text: string }[],
): Source {
  const srcId = id();
  transaction(db, () => {
    db.prepare("INSERT INTO sources (id, study_set_id, kind, name, is_paper) VALUES (?, ?, ?, ?, ?)").run(
      srcId,
      setId,
      kind,
      name,
      looksLikePaper(name, chunks.slice(0, 3).map((c) => c.text).join("\n")) ? 1 : 0,
    );
    const insChunk = db.prepare("INSERT INTO chunks (id, source_id, study_set_id, ord, locator, text) VALUES (?, ?, ?, ?, ?, ?)");
    const insFts = db.prepare("INSERT INTO chunks_fts (text, chunk_id, study_set_id) VALUES (?, ?, ?)");
    chunks.forEach((c, i) => {
      const cid = id();
      insChunk.run(cid, srcId, setId, i, c.locator, c.text);
      insFts.run(c.text, cid, setId);
    });
  });
  return db.prepare("SELECT * FROM sources WHERE id = ?").get(srcId) as unknown as Source;
}

export function listSources(db: DatabaseSync, setId: string): (Source & { chunks: number })[] {
  return db
    .prepare(
      "SELECT s.*, (SELECT COUNT(*) FROM chunks c WHERE c.source_id = s.id) AS chunks FROM sources s WHERE study_set_id = ? ORDER BY created_at",
    )
    .all(setId) as unknown as (Source & { chunks: number })[];
}

export function deleteSource(db: DatabaseSync, srcId: string): void {
  db.prepare("DELETE FROM chunks_fts WHERE chunk_id IN (SELECT id FROM chunks WHERE source_id = ?)").run(srcId);
  db.prepare("DELETE FROM images WHERE id = ?").run(`file-${srcId}`);
  db.prepare("DELETE FROM sources WHERE id = ?").run(srcId);
}

export function setSourcePaper(db: DatabaseSync, srcId: string, paper: boolean): void {
  db.prepare("UPDATE sources SET is_paper = ? WHERE id = ?").run(paper ? 1 : 0, srcId);
}

export function sourceChunks(db: DatabaseSync, srcId: string): ChunkRow[] {
  return db.prepare("SELECT id, source_id, locator, text FROM chunks WHERE source_id = ? ORDER BY ord").all(srcId) as unknown as ChunkRow[];
}

/** Put right what was misheard or misread. The search finds the new words. */
export function correctChunk(db: DatabaseSync, chunkId: string, text: string): void {
  transaction(db, () => {
    db.prepare("UPDATE chunks SET text = ? WHERE id = ?").run(text, chunkId);
    db.prepare("UPDATE chunks_fts SET text = ? WHERE chunk_id = ?").run(text, chunkId);
  });
}

export function allChunks(db: DatabaseSync, setId: string): ChunkRow[] {
  return db
    .prepare(
      "SELECT c.id, c.source_id, c.locator, c.text, s.name AS source_name FROM chunks c JOIN sources s ON s.id = c.source_id WHERE c.study_set_id = ? ORDER BY s.created_at, c.ord",
    )
    .all(setId) as unknown as ChunkRow[];
}

export function getChunk(db: DatabaseSync, chunkId: string): ChunkRow | null {
  return (
    (db
      .prepare("SELECT c.id, c.source_id, c.locator, c.text, s.name AS source_name FROM chunks c JOIN sources s ON s.id = c.source_id WHERE c.id = ?")
      .get(chunkId) as unknown as ChunkRow) ?? null
  );
}

/** Full-text search inside one study set, best matches first. */
export function searchChunks(db: DatabaseSync, setId: string, query: string, limit = 6): ChunkRow[] {
  const terms = query
    .toLowerCase()
    .match(/[\p{L}\p{N}]{2,}/gu)
    ?.slice(0, 24)
    .map((t) => `"${t}"`)
    .join(" OR ");
  if (!terms) return [];
  return db
    .prepare(
      `SELECT c.id, c.source_id, c.locator, c.text, s.name AS source_name
       FROM chunks_fts f JOIN chunks c ON c.id = f.chunk_id JOIN sources s ON s.id = c.source_id
       WHERE chunks_fts MATCH ? AND f.study_set_id = ? ORDER BY bm25(chunks_fts) LIMIT ?`,
    )
    .all(terms, setId, limit) as unknown as ChunkRow[];
}

/* ---------- generated artifacts (notes, quiz, formulas…) ---------- */

export function saveArtifact(db: DatabaseSync, setId: string, kind: string, value: unknown): void {
  db.prepare(
    "INSERT INTO artifacts (study_set_id, kind, json) VALUES (?, ?, ?) ON CONFLICT(study_set_id, kind) DO UPDATE SET json = excluded.json, updated_at = datetime('now')",
  ).run(setId, kind, JSON.stringify(value));
}

export function getArtifact<T>(db: DatabaseSync, setId: string, kind: string): T | null {
  const row = db.prepare("SELECT json FROM artifacts WHERE study_set_id = ? AND kind = ?").get(setId, kind) as
    | { json: string }
    | undefined;
  return row ? (JSON.parse(row.json) as T) : null;
}

/* ---------- attempts and tutor history ---------- */

export function recordAttempt(
  db: DatabaseSync,
  a: { setId: string; activity: string; question: string; correct: boolean; confidence?: number | null; score?: number | null; /** What the student answered, and what was right. Kept for the mistakes page. */ given?: string; expected?: string },
): void {
  const kept = (s?: string) => (a.correct ? null : s?.trim().slice(0, 4000) || null);
  db.prepare(
    "INSERT INTO attempts (study_set_id, activity, question, correct, confidence, score, given, expected) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
  ).run(a.setId, a.activity, a.question, a.correct ? 1 : 0, a.confidence ?? null, a.score ?? null, kept(a.given), kept(a.expected));
}

/** An appeal changed the mark: correct the attempt it was about instead of adding one. */
export function remarkAttempt(db: DatabaseSync, a: { setId: string; activity: string; question: string; correct: boolean; score: number }): void {
  db.prepare(
    "UPDATE attempts SET correct = ?, score = ? WHERE rowid = (SELECT rowid FROM attempts WHERE study_set_id = ? AND activity = ? AND question = ? ORDER BY datetime(created_at) DESC, id DESC LIMIT 1)",
  ).run(a.correct ? 1 : 0, a.score, a.setId, a.activity, a.question);
}

export interface CalibrationRow {
  confidence: number;
  n: number;
  accuracy: number;
}

/** Predicted vs actual: accuracy at each self-rated confidence level (1–5). */
export function calibration(db: DatabaseSync, setId: string): CalibrationRow[] {
  return db
    .prepare(
      "SELECT confidence, COUNT(*) AS n, AVG(correct) AS accuracy FROM attempts WHERE study_set_id = ? AND confidence IS NOT NULL GROUP BY confidence ORDER BY confidence",
    )
    .all(setId) as unknown as CalibrationRow[];
}

export function addTutorMessage(db: DatabaseSync, setId: string, thread: string, role: string, content: string): void {
  db.prepare("INSERT INTO tutor_messages (study_set_id, thread, role, content) VALUES (?, ?, ?, ?)").run(setId, thread, role, content);
}

export function tutorThread(db: DatabaseSync, setId: string, thread: string): { role: string; content: string }[] {
  const rows = db
    .prepare("SELECT role, content FROM tutor_messages WHERE study_set_id = ? AND thread = ? ORDER BY datetime(created_at), id")
    .all(setId, thread) as unknown as { role: string; content: string }[];
  // SQLite rows have no prototype, and React refuses to send those to the browser.
  return rows.map((r) => ({ ...r }));
}
