/* eslint-disable @typescript-eslint/no-explicit-any -- rows as SQLite gives them */
import { copyFileSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll } from "vitest";
import type { DatabaseSync } from "node:sqlite";
import { insertCards, listCards, reviewCard } from "./cards";
import { addSource, addTutorMessage, createStudySet, openDb, saveArtifact, SCHEMA, setSetting } from "./db";
import { connect } from "./db/connect";
import { addOcclusionCards } from "./occlusion";
import { readBackup, writeBackup } from "./backup";
import { mergeRows } from "./merge";
import { migrate } from "./db/migrate";

export const SECRET = "sk-test-DO-NOT-EXPORT-123";
const CACHE = fileURLToPath(new URL("../../../../.cache/", import.meta.url));
const dirs: string[] = [];
const opened: DatabaseSync[] = [];
/** A new, empty folder inside the project, for a library on disk. */
export function tmp(): string {
  mkdirSync(CACHE, { recursive: true });
  const dir = mkdtempSync(path.join(CACHE, "test-"));
  dirs.push(dir);
  return path.join(dir, "openchalk.db");
}
afterAll(() => {
  for (const db of opened) if (db.isOpen) db.close(); // Windows keeps open files
  for (const d of dirs) rmSync(d, { recursive: true, force: true, maxRetries: 5 });
});

/** A library as the first version of the app left it. */
export function firstVersion(file: string): DatabaseSync {
  const db = connect(file);
  db.exec("PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL;");
  db.exec(SCHEMA);
  opened.push(db);
  return db;
}

/** A full library, made only with the app's own functions, and not yet migrated. */
export function oldLibrary(file = ":memory:") {
  const db = firstVersion(file);
  setSetting(db, "provider", { provider: "groq", model: "m", apiKey: SECRET });
  const set = createStudySet(db, "Circuits", "Electrical");
  const src = addSource(db, set.id, "pdf", "lec1.pdf", [{ locator: "p. 1", text: "Kirchhoff current law" }, { locator: "p. 2", text: "Thevenin equivalent" }]);
  insertCards(db, set.id, ["KCL?", "KVL?", "Ohm?"].map((front) => ({ kind: "basic" as const, front, back: "b", status: "active" as const })), new Date("2026-01-01T00:00:00Z"));
  insertCards(db, set.id, [{ kind: "basic", front: "Suggested?", back: "b" }]);
  addOcclusionCards(db, set.id, "Diagram", "data:image/png;base64,iVBORw0KGgo=", [{ x: 0.1, y: 0.1, w: 0.2, h: 0.2, label: "R1" }]);
  saveArtifact(db, set.id, "exam", { date: "2026-05-01", minutesPerDay: 60, mockMinutes: 60, startedOn: "2026-01-01" });
  // Written as the first version did: later columns are not there yet.
  db.prepare("INSERT INTO attempts (study_set_id, activity, question, correct, confidence) VALUES (?, 'quiz', 'q1', 0, 4)").run(set.id);
  addTutorMessage(db, set.id, "main", "user", "Hi");
  addTutorMessage(db, set.id, "main", "assistant", "Hello");
  const card = listCards(db, set.id, "active")[0].id;
  reviewCard(db, card, "good", new Date("2026-01-02T10:00:00Z"));
  reviewCard(db, card, "good", new Date("2026-01-03T10:00:00Z"));
  return { db, set: set.id, src: src.id, card };
}

/** The same library on two devices. */
export async function twoDevices() {
  const a = oldLibrary();
  migrate(a.db);
  const b = openDb(":memory:");
  migrate(b);
  await sync(a.db, b);
  return { ...a, a: a.db, b };
}
export async function sync(from: DatabaseSync, to: DatabaseSync, opts = {}) {
  return mergeRows(to, (await readBackup(await writeBackup(from, "dev"))).rows, opts);
}
/** Everything that matters, without row numbers. */
export function contents(db: DatabaseSync) {
  const all = (sql: string) => db.prepare(sql).all().map((r) => ({ ...r }));
  return {
    sets: all("SELECT id, title, subject FROM study_sets ORDER BY id"), sources: all("SELECT id, name FROM sources ORDER BY id"),
    chunks: all("SELECT id, text FROM chunks ORDER BY id"), fts: all("SELECT chunk_id, text FROM chunks_fts ORDER BY chunk_id"),
    artifacts: all("SELECT study_set_id, kind, json FROM artifacts ORDER BY 1, 2"),
    cards: all("SELECT id, front, back, status, fsrs, due FROM cards ORDER BY id").map((c: any) => ({ ...c, fsrs: JSON.parse(c.fsrs) })),
    reviews: all("SELECT uid, card_id, grade, reviewed_at FROM reviews ORDER BY uid"),
    attempts: all("SELECT uid, question, correct, score, given, expected, why FROM attempts ORDER BY uid"),
    messages: all("SELECT uid, thread, role, content FROM tutor_messages ORDER BY uid"),
    images: all("SELECT id, hex(data) AS h FROM images ORDER BY id"), gone: all("SELECT * FROM deletions ORDER BY 1, 2"),
  };
}
export { copyFileSync };
