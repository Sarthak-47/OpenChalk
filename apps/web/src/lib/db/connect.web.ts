import type { DatabaseSync } from "node:sqlite";

/** On the website the worker opens the file first (that part is async) and leaves it here. */
let opened: DatabaseSync | null = null;
export const provide = (db: DatabaseSync | null) => void (opened = db);
export function connect(): DatabaseSync {
  if (!opened) throw new Error("The library is not open yet.");
  return opened;
}
/** Copies cannot be kept next to the library here: Settings saves them as files instead. A merge or an upgrade is still undone whole if it fails. */
export function keepCopy(): void {}
export function keepDaily(): void {}
