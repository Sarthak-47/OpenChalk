import { existsSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

/** Open the library file. The website uses connect.web.ts instead. */
export function connect(file?: string): DatabaseSync {
  const target = file ?? path.join(process.env.OPENCHALK_DATA_DIR ?? path.resolve(process.cwd(), "data"), "openchalk.db");
  if (target !== ":memory:") mkdirSync(path.dirname(target), { recursive: true });
  return new DatabaseSync(target);
}

const KEEP: Record<string, number> = { daily: 7 };

/** One copy a day, on the days OpenChalk is used. */
export function keepDaily(db: DatabaseSync): void {
  const file = db.location();
  const dir = file && path.join(path.dirname(file), "copies");
  if (!dir) return;
  const today = `daily-${new Date().toISOString().slice(0, 10)}`;
  if (existsSync(dir) && readdirSync(dir).some((f) => f.startsWith(today))) return;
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
  const dir = path.join(path.dirname(file), "copies");
  mkdirSync(dir, { recursive: true });
  const name = `${label}-${new Date().toISOString().replace(/[:.]/g, "-")}-${process.pid}.db`;
  db.prepare("VACUUM INTO ?").run(path.join(dir, name));
  const mine = readdirSync(dir).filter((f) => f.startsWith(`${label}-`) && f.endsWith(".db")).sort();
  for (const f of mine.slice(0, -(KEEP[label] ?? 5))) rmSync(path.join(dir, f), { force: true });
}
