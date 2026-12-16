import { mkdirSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

/**
 * Local-first storage: one SQLite file holds a student's whole library.
 * Lives in ./data (git-ignored) unless OPENCHALK_DATA_DIR says otherwise.
 */

const SCHEMA = `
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
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS chunks (
  id TEXT PRIMARY KEY,
  source_id TEXT NOT NULL REFERENCES sources(id) ON DELETE CASCADE,
  locator TEXT NOT NULL,
  text TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS cards (
  id TEXT PRIMARY KEY,
  study_set_id TEXT NOT NULL REFERENCES study_sets(id) ON DELETE CASCADE,
  front TEXT NOT NULL,
  back TEXT NOT NULL,
  source_chunk_id TEXT REFERENCES chunks(id) ON DELETE SET NULL,
  fsrs TEXT NOT NULL
);
`;

export function openDb(file?: string): DatabaseSync {
  const target = file ?? path.join(process.env.OPENCHALK_DATA_DIR ?? path.resolve(process.cwd(), "data"), "openchalk.db");
  if (target !== ":memory:") mkdirSync(path.dirname(target), { recursive: true });
  const db = new DatabaseSync(target);
  db.exec("PRAGMA foreign_keys = ON;");
  db.exec(SCHEMA);
  return db;
}

export interface StudySet {
  id: string;
  title: string;
  subject: string | null;
  created_at: string;
}

export function createStudySet(db: DatabaseSync, title: string, subject: string | null = null): StudySet {
  const id = crypto.randomUUID();
  db.prepare("INSERT INTO study_sets (id, title, subject) VALUES (?, ?, ?)").run(id, title, subject);
  return db.prepare("SELECT * FROM study_sets WHERE id = ?").get(id) as unknown as StudySet;
}

export function listStudySets(db: DatabaseSync): StudySet[] {
  return db.prepare("SELECT * FROM study_sets ORDER BY created_at DESC, rowid DESC").all() as unknown as StudySet[];
}
