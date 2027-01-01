import { openBytes } from "../../../site/sqlite";
import type { Inside } from "./types";

/** As file.ts, with the SQLite that runs in the browser. Nothing touches a disk. */

export async function readInside<T>(bytes: Uint8Array, work: (db: Inside) => T): Promise<T> {
  const { db } = await openBytes(bytes);
  try {
    return work(db);
  } finally {
    db.close();
  }
}

export async function makeInside(work: (db: Inside) => void): Promise<Uint8Array> {
  const { db, bytes } = await openBytes();
  try {
    db.exec("BEGIN");
    work(db);
    db.exec("COMMIT");
    return bytes();
  } finally {
    db.close();
  }
}
