import type { DatabaseSync } from "node:sqlite";
import type { LibraryCopy } from "./types";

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
export function refreshDaily(): void {}
/** The whole library is read into memory here anyway, and SQLite says so itself when a part is damaged. */
export const CHECK_ON_OPEN = false;
export const libraryCopies = (): LibraryCopy[] => [];
export function putBack(): void {
  throw new Error("The website keeps no copies of its own. Add a saved copy in Settings.");
}
