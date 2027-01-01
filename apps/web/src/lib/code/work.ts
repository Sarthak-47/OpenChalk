import type { Db } from "../db/types";

/** What the student has written in the Code pages, and when a solved problem is worth doing again. */

export interface Work {
  id: string;
  code: string;
  /** How often it was solved, counting only times it was due. 0 with a date: solved after looking at the answer. */
  passes: number;
  passed_at: string | null;
  created_at: string;
  updated_at: string;
}

const DAY = 86_400_000;
const GAPS = [1, 3, 10, 30, 90];
/** When to do it again. Null until it is solved. */
export function dueAt(w: Pick<Work, "passes" | "passed_at">): number | null {
  return w.passed_at ? Date.parse(w.passed_at) + GAPS[Math.min(w.passes, GAPS.length - 1)] * DAY : null;
}

export const isOwn = (id: string) => id.startsWith("own-");

export const allWork = (db: Db): Work[] => db.prepare("SELECT * FROM code_work ORDER BY updated_at DESC").all() as unknown as Work[];
export const getWork = (db: Db, id: string): Work | undefined => db.prepare("SELECT * FROM code_work WHERE id = ?").get(id) as Work | undefined;

export function saveWork(db: Db, id: string, code: string, now = new Date()): void {
  const t = now.toISOString();
  db.prepare("INSERT INTO code_work (id, code, created_at, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET code = excluded.code, updated_at = excluded.updated_at WHERE code <> excluded.code").run(id, code, t, t);
}

/** All tests passed. Solving it again on the same day proves nothing new, so only a pass that was due counts. */
export function passWork(db: Db, id: string, code: string, looked: boolean, now = new Date()): Work {
  saveWork(db, id, code, now);
  const w = getWork(db, id)!;
  const due = dueAt(w);
  const t = now.toISOString();
  if (due === null || due <= now.getTime()) db.prepare("UPDATE code_work SET passes = ?, passed_at = ?, updated_at = ? WHERE id = ?").run(looked ? 0 : w.passes + 1, t, t, id);
  return getWork(db, id)!;
}

export const deleteWork = (db: Db, id: string) => void db.prepare("DELETE FROM code_work WHERE id = ?").run(id);
