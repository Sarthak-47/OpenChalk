/** A row as SQLite gives it: the columns depend on the query. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Row = Record<string, any>;

/** The part of node:sqlite's DatabaseSync that backup, merge and migrations use. SQLite WASM fits it with a small adapter. */
export type Value = string | number | bigint | null | Uint8Array;
export interface Statement {
  all(...p: Value[]): Row[];
  get(...p: Value[]): Row | undefined;
  run(...p: Value[]): unknown;
}
export interface Db {
  exec(sql: string): unknown;
  prepare(sql: string): Statement;
}

export function transaction<T>(db: Db, work: () => T): T {
  db.exec("BEGIN IMMEDIATE");
  try {
    const out = work();
    db.exec("COMMIT");
    return out;
  } catch (e) {
    try { db.exec("ROLLBACK"); } catch { /* a full disk has already rolled it back */ }
    throw e;
  }
}

/** A copy of the whole library that OpenChalk set aside by itself. */
export interface LibraryCopy {
  name: string;
  at: string;
  subjects: number;
  cards: number;
}
