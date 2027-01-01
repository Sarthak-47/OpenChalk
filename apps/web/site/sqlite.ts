import sqlite3InitModule, { type Database, type PreparedStatement, type SAHPoolUtil } from "@sqlite.org/sqlite-wasm";
import type { DatabaseSync } from "node:sqlite";

/**
 * The part of node:sqlite's DatabaseSync that lib/ uses, over SQLite WASM.
 * Statements are cached by their SQL because the browser has no finaliser to
 * free them; the least recently used one goes when there are too many.
 */
const MAX_STATEMENTS = 200;

class Wasm {
  private cache = new Map<string, PreparedStatement>();
  constructor(readonly raw: Database, private lib: Awaited<ReturnType<typeof sqlite3InitModule>>) {}

  private stmt(sql: string): PreparedStatement {
    let s = this.cache.get(sql);
    if (s) this.cache.delete(sql);
    else {
      s = this.raw.prepare(sql);
      if (this.cache.size >= MAX_STATEMENTS) {
        const [old, victim] = this.cache.entries().next().value!;
        victim.finalize();
        this.cache.delete(old);
      }
    }
    this.cache.set(sql, s);
    return s;
  }

  private use<T>(sql: string, args: unknown[], work: (s: PreparedStatement) => T): T {
    const s = this.stmt(sql);
    try {
      if (args.length !== s.parameterCount) throw new Error(`This statement takes ${s.parameterCount} values, not ${args.length}.`);
      args.forEach((a, i) => {
        // node:sqlite refuses these too, so a mistake shows up in both builds.
        if (a === undefined || typeof a === "boolean") throw new TypeError(`Provided value cannot be bound to SQLite parameter ${i + 1}.`);
        s.bind(i + 1, a as never);
      });
      return work(s);
    } catch (e) {
      // A full disk comes back as a plain write error here.
      if (/SQLITE_(IOERR|FULL)/.test((e as Error).message)) throw new Error("Your browser did not save the last change. It may be out of space. Save a copy from Settings, then free some space.");
      throw e;
    } finally {
      s.reset(true);
    }
  }

  prepare(sql: string) {
    this.stmt(sql); // a mistake in the SQL is reported here, as in Node
    return {
      get: (...a: unknown[]) => this.use(sql, a, (s) => (s.step() ? s.get({}) : undefined)),
      all: (...a: unknown[]) =>
        this.use(sql, a, (s) => {
          const rows: unknown[] = [];
          while (s.step()) rows.push(s.get({}));
          return rows;
        }),
      run: (...a: unknown[]) =>
        this.use(sql, a, (s) => {
          while (s.step());
          return { changes: this.raw.changes(), lastInsertRowid: Number(this.lib.capi.sqlite3_last_insert_rowid(this.raw)) };
        }),
    };
  }
  exec(sql: string): void {
    this.raw.exec(sql);
  }
  close(): void {
    for (const s of this.cache.values()) s.finalize();
    this.cache.clear();
    this.raw.close();
  }
}

const FILE = "/openchalk.db";
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function openLibrary(): Promise<{ db: DatabaseSync; pool: SAHPoolUtil; version: string; exportFile: () => Uint8Array; close: () => void }> {
  const lib = await sqlite3InitModule();
  let pool: SAHPoolUtil | undefined;
  // A tab that has just closed can hold on to its files for a moment longer than its lock.
  for (let tries = 0; !pool; tries++) {
    try {
      pool = await lib.installOpfsSAHPoolVfs({ name: `openchalk${tries || ""}`, directory: "/openchalk-db" });
    } catch (e) {
      if (tries >= 20) throw e;
      await wait(100);
    }
  }
  const p = pool;
  const db = new Wasm(new p.OpfsSAHPoolDb(FILE), lib);
  return { db: db as unknown as DatabaseSync, pool: p, version: lib.version.libVersion, exportFile: () => p.exportFile(FILE) as Uint8Array, close: () => {
    db.close();
    p.pauseVfs(); // lets go of the files, so another tab can open them
  } };
}

/** A database in memory, empty or from the bytes of a file. */
export async function openBytes(file?: Uint8Array): Promise<{ db: DatabaseSync; bytes: () => Uint8Array }> {
  const lib = await sqlite3InitModule();
  const raw = new lib.oo1.DB(":memory:");
  if (file) {
    const at = lib.wasm.allocFromTypedArray(file);
    // Marked for a write-ahead log, which needs a second file: nothing opens that in memory. The mark is all there is to it.
    if (file[18] === 2) lib.wasm.heap8u().fill(1, Number(at) + 18, Number(at) + 20);
    const code = lib.capi.sqlite3_deserialize(raw, "main", at, file.byteLength, file.byteLength, lib.capi.SQLITE_DESERIALIZE_FREEONCLOSE);
    if (code) {
      raw.close();
      throw new Error("This file could not be read.");
    }
  }
  return { db: new Wasm(raw, lib) as unknown as DatabaseSync, bytes: () => lib.capi.sqlite3_js_db_export(raw) };
}
