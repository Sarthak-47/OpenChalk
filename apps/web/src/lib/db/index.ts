import { mkdirSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { looksLikePaper } from "../exam-map";

/**
 * Local-first storage: one SQLite file holds a student's whole library.
 * Lives in ./data (git-ignored) unless OPENCHALK_DATA_DIR says otherwise.
 */

const SCHEMA = `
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

let shared: DatabaseSync | null = null;

export function openDb(file?: string): DatabaseSync {
  const target = file ?? path.join(process.env.OPENCHALK_DATA_DIR ?? path.resolve(process.cwd(), "data"), "openchalk.db");
  if (target !== ":memory:") mkdirSync(path.dirname(target), { recursive: true });
  const db = new DatabaseSync(target);
  db.exec("PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL;");
  db.exec(SCHEMA);
  // Columns added since the first version, for libraries made before them.
  addColumn(db, "sources", "is_paper", "INTEGER NOT NULL DEFAULT 0");
  addColumn(db, "cards", "occlusion", "TEXT");
  return db;
}

function addColumn(db: DatabaseSync, table: string, name: string, type: string): void {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
  if (!cols.some((c) => c.name === name)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${type}`);
}

/** One connection per server process. */
export function getDb(): DatabaseSync {
  shared ??= openDb();
  return shared;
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
  db.exec("BEGIN");
  try {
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
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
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
  db.prepare("DELETE FROM sources WHERE id = ?").run(srcId);
}

export function setSourcePaper(db: DatabaseSync, srcId: string, paper: boolean): void {
  db.prepare("UPDATE sources SET is_paper = ? WHERE id = ?").run(paper ? 1 : 0, srcId);
}

export function sourceChunks(db: DatabaseSync, srcId: string): ChunkRow[] {
  return db.prepare("SELECT id, source_id, locator, text FROM chunks WHERE source_id = ? ORDER BY ord").all(srcId) as unknown as ChunkRow[];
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
  a: { setId: string; activity: string; question: string; correct: boolean; confidence?: number | null; score?: number | null },
): void {
  db.prepare(
    "INSERT INTO attempts (study_set_id, activity, question, correct, confidence, score) VALUES (?, ?, ?, ?, ?, ?)",
  ).run(a.setId, a.activity, a.question, a.correct ? 1 : 0, a.confidence ?? null, a.score ?? null);
}

/** An appeal changed the mark: correct the attempt it was about instead of adding one. */
export function remarkAttempt(db: DatabaseSync, a: { setId: string; activity: string; question: string; correct: boolean; score: number }): void {
  db.prepare(
    "UPDATE attempts SET correct = ?, score = ? WHERE rowid = (SELECT rowid FROM attempts WHERE study_set_id = ? AND activity = ? AND question = ? ORDER BY rowid DESC LIMIT 1)",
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
    .prepare("SELECT role, content FROM tutor_messages WHERE study_set_id = ? AND thread = ? ORDER BY id")
    .all(setId, thread) as unknown as { role: string; content: string }[];
  // SQLite rows have no prototype, and React refuses to send those to the browser.
  return rows.map((r) => ({ ...r }));
}
