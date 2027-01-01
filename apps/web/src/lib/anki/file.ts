import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { Inside } from "./types";

/** SQLite files in memory, as they lie inside a package. The website uses file.web.ts instead. */

function beside<T>(work: (file: string) => T): T {
  const dir = mkdtempSync(path.join(tmpdir(), "openchalk-"));
  try {
    return work(path.join(dir, "collection.db"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export async function readInside<T>(bytes: Uint8Array, work: (db: Inside) => T): Promise<T> {
  return beside((file) => {
    writeFileSync(file, bytes);
    const db = new DatabaseSync(file, { readOnly: true });
    try {
      return work(db as unknown as Inside);
    } finally {
      db.close();
    }
  });
}

export async function makeInside(work: (db: Inside) => void): Promise<Uint8Array> {
  return beside((file) => {
    const db = new DatabaseSync(file);
    try {
      db.exec("BEGIN");
      work(db as unknown as Inside);
      db.exec("COMMIT");
    } finally {
      db.close();
    }
    return new Uint8Array(readFileSync(file));
  });
}
