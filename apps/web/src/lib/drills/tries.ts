import type { Db } from "../db/types";
import type { Level } from "./types";

/** Every numerical the student answered, and what that says about them. */
export interface Try {
  drill: string;
  level: Level;
  number: number;
  correct: number;
  /** With the hint or the worked solution in view. */
  helped: number;
  created_at: string;
}

export function addTry(db: Db, t: Omit<Try, "created_at">, now = new Date()): void {
  db.prepare("INSERT INTO drill_tries (uid, drill, level, number, correct, helped, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)").run(crypto.randomUUID(), t.drill, t.level, t.number, t.correct, t.helped, now.toISOString());
}

/** From the oldest to the newest. */
export const triesOf = (db: Db, drill: string): Try[] => db.prepare("SELECT drill, level, number, correct, helped, created_at FROM drill_tries WHERE drill = ? ORDER BY created_at, number, uid").all(drill) as unknown as Try[];

export function allTries(db: Db): Map<string, Try[]> {
  const out = new Map<string, Try[]>();
  for (const t of db.prepare("SELECT drill, level, number, correct, helped, created_at FROM drill_tries ORDER BY created_at, number, uid").all() as unknown as Try[]) out.set(t.drill, [...(out.get(t.drill) ?? []), t]);
  return out;
}

const clean = (t: Try) => !!t.correct && !t.helped;
/** How many in a row, counted from the end. */
function run(tries: Try[]): number {
  const broken = tries.findLastIndex((t) => !clean(t));
  return tries.length - 1 - broken;
}

export type State = "new" | "wrong" | "going" | "solid";
export interface Standing {
  state: State;
  asked: number;
  right: number;
  /** When a solid one should be tried again. */
  due: number | null;
}

const DAY = 86_400_000;
const GAPS = [1, 3, 10, 30, 90];
/** Two right in a row without help, at exam level or above, is solid. Each later day it is right again makes the gap longer. */
export function standing(tries: Try[]): Standing {
  const asked = tries.length, right = tries.filter((t) => t.correct).length, last = tries.at(-1);
  if (!last) return { state: "new", asked, right, due: null };
  if (!clean(last)) return { state: last.correct ? "going" : "wrong", asked, right, due: null };
  const row = tries.slice(asked - run(tries)).filter((t) => t.level > 1);
  if (row.length < 2) return { state: "going", asked, right, due: null };
  const days = new Set(row.map((t) => t.created_at.slice(0, 10))).size;
  return { state: "solid", asked, right, due: Date.parse(row.at(-1)!.created_at) + GAPS[Math.min(days, GAPS.length) - 1] * DAY };
}

/** Up after two in a row without help, down after two misses in a row. New ones begin at exam level. */
export function levelFor(tries: Try[]): Level {
  const last = tries.at(-1);
  if (!last) return 2;
  let here = tries.length;
  while (here > 0 && tries[here - 1].level === last.level) here--;
  const stay = tries.slice(here);
  if (last.level < 3 && run(stay) >= 2) return (last.level + 1) as Level;
  if (last.level > 1 && stay.length >= 2 && stay.slice(-2).every((t) => !t.correct)) return (last.level - 1) as Level;
  return last.level;
}

/** The next question at this level that was not asked yet. */
export const freshNumber = (tries: Try[], level: Level) => Math.max(0, ...tries.filter((t) => t.level === level).map((t) => t.number)) + 1;

/** What to take next out of several: what went wrong, what is due, what is new, then the one left alone the longest. */
export function pickNext(ids: string[], tries: Map<string, Try[]>, not?: string, now = Date.now()): string | undefined {
  const rank = (id: string) => {
    const s = standing(tries.get(id) ?? []);
    return s.state === "wrong" ? 0 : s.due && s.due <= now ? 1 : s.state === "new" ? 2 : s.state === "going" ? 3 : 4;
  };
  const when = (id: string) => tries.get(id)?.at(-1)?.created_at ?? "";
  // What was asked just now comes last, even if it went wrong: it is better after something else.
  const recent = ids.filter((id) => when(id) && now - Date.parse(when(id)) < DAY / 2).sort((a, b) => when(b).localeCompare(when(a))).slice(0, Math.min(3, Math.floor(ids.length / 2)));
  return ids.filter((id) => id !== not).sort((a, b) => Number(recent.includes(a)) - Number(recent.includes(b)) || rank(a) - rank(b) || when(a).localeCompare(when(b)))[0];
}
