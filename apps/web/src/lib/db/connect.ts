import { copyFileSync, existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { LibraryCopy } from "./types";

const libraryFile = () => path.join(process.env.OPENCHALK_DATA_DIR ?? path.resolve(process.cwd(), "data"), "openchalk.db");

/** Open the library file. The website uses connect.web.ts instead. */
export function connect(file?: string): DatabaseSync {
  const target = file ?? libraryFile();
  if (target !== ":memory:") mkdirSync(path.dirname(target), { recursive: true });
  return new DatabaseSync(target);
}

/** Reading the whole file once at the start finds damage before anything is written over it. */
export const CHECK_ON_OPEN = true;

const DAYS = 7;
const OTHERS = 5;
const dirFor = (file: string) => path.join(path.dirname(file), "copies");
const list = (dir: string) => (existsSync(dir) ? readdirSync(dir) : []);
/** Kept for later use by hand: a copy of this moment, whatever happens next. */
const stamp = () => new Date().toISOString().replace(/[:.]/g, "-");

/** The first copy of a day, on the days OpenChalk is used. */
export function keepDaily(db: DatabaseSync): void {
  const file = db.location();
  if (!file || list(dirFor(file)).some((f) => f.startsWith(`daily-${new Date().toISOString().slice(0, 10)}`) && f.endsWith(".db"))) return;
  refreshDaily(db);
}

/** Another copy of today, with the work done since the first. */
export function refreshDaily(db: DatabaseSync): void {
  try {
    keepCopy(db, "daily");
  } catch (e) {
    console.error("The daily copy could not be made:", (e as Error).message); // a full disk must not stop the app
  }
}

/** Set a whole copy of the library aside, in "copies" next to it, before something changes a lot of it. */
export function keepCopy(db: DatabaseSync, label: string): void {
  const file = db.location();
  if (!file) return; // in memory
  const dir = dirFor(file);
  mkdirSync(dir, { recursive: true });
  const name = `${label}-${stamp()}-${process.pid}.db`;
  // A copy gets its name only when it is whole: one cut off halfway would open as an empty library.
  const part = path.join(dir, `${name}.part`);
  try {
    db.prepare("VACUUM INTO ?").run(part);
    if (!look(part)) throw new Error("The copy was not whole.");
    renameSync(part, path.join(dir, name));
  } catch (e) {
    rmSync(part, { force: true });
    throw e;
  }
  prune(dir, label);
}

/** Seven days of daily copies: the last of each day, and for today the first as well. Five of every other kind. */
function prune(dir: string, label: string): void {
  const mine = list(dir).filter((f) => f.startsWith(`${label}-`) && f.endsWith(".db")).sort();
  let keep = mine.slice(-OTHERS);
  if (label === "daily") {
    const byDay = new Map<string, string[]>();
    for (const f of mine) byDay.set(f.slice(0, 16), [...(byDay.get(f.slice(0, 16)) ?? []), f]);
    keep = [...byDay.values()].slice(-DAYS).flatMap((day, i, all) => (i === all.length - 1 ? [day[0], day.at(-1)!] : [day.at(-1)!]));
  }
  for (const f of mine) if (!keep.includes(f)) rmSync(path.join(dir, f), { force: true });
  // Left by a program that was stopped while copying.
  for (const f of list(dir)) if (f.endsWith(".db.part") && Date.now() - statSync(path.join(dir, f)).mtimeMs > 3_600_000) rmSync(path.join(dir, f), { force: true });
}

/** What a copy holds, or null when it is not a whole library. */
function look(file: string): Pick<LibraryCopy, "subjects" | "cards"> | null {
  let db: DatabaseSync | undefined;
  try {
    db = new DatabaseSync(file, { readOnly: true });
    if (db.prepare("PRAGMA quick_check(1)").get()?.quick_check !== "ok") return null;
    const count = (t: string) => Number(db!.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get()!.n);
    return { subjects: count("study_sets"), cards: count("cards") };
  } catch {
    return null;
  } finally {
    db?.close();
  }
}

/** The whole copies next to the library, newest first. */
export function libraryCopies(file = libraryFile()): LibraryCopy[] {
  const dir = dirFor(file);
  return list(dir)
    .filter((f) => f.endsWith(".db"))
    .map((name) => ({ name, at: statSync(path.join(dir, name)).mtime.toISOString() }))
    .sort((a, b) => (a.at < b.at ? 1 : -1))
    .flatMap((c) => {
      const has = look(path.join(dir, c.name));
      return has?.subjects ? [{ ...c, ...has }] : [];
    });
}

/** Put a copy in the library's place. The file that was there is kept beside it. The library must be closed. */
export function putBack(name: string, file = libraryFile()): void {
  const from = path.join(dirFor(file), name);
  if (path.basename(name) !== name || !list(dirFor(file)).includes(name) || !look(from)) throw new Error("That copy is no longer there.");
  const aside = path.join(path.dirname(file), `set-aside-${stamp()}.db`);
  const parts = ["", "-wal", "-shm"].filter((x) => existsSync(file + x));
  for (const x of parts) renameSync(file + x, aside + x);
  try {
    copyFileSync(from, file);
  } catch (e) {
    rmSync(file, { force: true });
    for (const x of parts) renameSync(aside + x, file + x);
    throw e;
  }
}
