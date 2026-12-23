import { mkdirSync, readdirSync, rmSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

/** Open the library file. The website uses connect.web.ts instead. */
export function connect(file?: string): DatabaseSync {
  const target = file ?? path.join(process.env.OPENCHALK_DATA_DIR ?? path.resolve(process.cwd(), "data"), "openchalk.db");
  if (target !== ":memory:") mkdirSync(path.dirname(target), { recursive: true });
  return new DatabaseSync(target);
}

const KEEP = 5;

/** Set a whole copy of the library aside, in "copies" next to it, before something changes a lot of it. */
export function keepCopy(db: DatabaseSync, label: string): void {
  const file = db.location();
  if (!file) return; // in memory
  const dir = path.join(path.dirname(file), "copies");
  mkdirSync(dir, { recursive: true });
  const name = `${label}-${new Date().toISOString().replace(/[:.]/g, "-")}-${process.pid}.db`;
  db.prepare("VACUUM INTO ?").run(path.join(dir, name));
  const mine = readdirSync(dir).filter((f) => f.startsWith(`${label}-`) && f.endsWith(".db")).sort();
  for (const f of mine.slice(0, -KEEP)) rmSync(path.join(dir, f), { force: true });
}
