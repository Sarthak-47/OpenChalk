import type { Problem, SqlTask } from "./problems/types";

/** What sqlsteps.py gives back, and the same told in words for the tutor. */

export type SqlValue = string | number | null;
export interface SqlTable {
  name: string;
  cols: string[];
  rows: SqlValue[][];
}
export interface SqlError {
  text: string;
  help: string;
  line: number | null;
}
/** One step a database takes: the rows it has at that point. */
export interface SqlStep {
  title: string;
  /** The name in WITH this step is part of. */
  over: string;
  say: string;
  cols: string[];
  rows: SqlValue[][];
  /** How many rows there are; `rows` holds the first. */
  n: number;
  /** For WHERE and HAVING: which rows stay. */
  keep?: boolean[];
  /** For GROUP BY: the number of each row's group. */
  groups?: number[];
  lines?: [number, number];
}
export interface SqlSteps {
  steps: SqlStep[];
  error?: SqlError;
}
export interface SqlResult {
  ok: boolean;
  cols?: string[];
  rows?: SqlValue[][];
  n?: number;
  note?: string;
  /** Rows that should not be there, and rows that should. */
  extra?: boolean[];
  missing?: boolean[];
  /** A column that SQLite lets through, and most databases do not. */
  warn?: string;
  error?: SqlError;
}
export interface SqlRun {
  ok: boolean;
  results: { line: number; cols: string[]; rows: SqlValue[][]; n: number }[];
  tables: (SqlTable & { n: number })[];
  error?: SqlError;
}

/** One's own queries have an id of their own kind, so that the page knows what it opens. */
export const isSql = (id: string, problem?: Problem) => !!problem?.sql || id.startsWith("own-sql-");

export const tablesOf = (task: SqlTask, set: number): SqlTable[] => task.tables.map((t, i) => ({ ...t, rows: task.sets[set].rows[i] }));
/** "id INTEGER PRIMARY KEY" is called id. */
export const columnName = (def: string) => def.split(" ")[0];

const cell = (v: SqlValue) => (v === null ? "NULL" : String(v));
export const rowsText = (cols: string[], rows: SqlValue[][], most = 8) => [cols.join(" | "), ...rows.slice(0, most).map((r) => r.map(cell).join(" | ")), ...(rows.length > most ? [`… ${rows.length - most} more`] : [])].join("\n");

/** The steps told in lines. Only the rows of the last ones, or it gets long. */
export function sqlStory(steps: SqlStep[], full = 2): string {
  return steps.map((s, i) => {
    const gone = s.keep ? `\nGone: ${s.rows.filter((_, j) => !s.keep![j]).slice(0, 5).map((r) => r.map(cell).join(" | ")).join("; ") || "none"}` : "";
    return `${s.over ? `${s.over}: ` : ""}${s.title}: ${s.say}${gone}${i >= steps.length - full ? `\n${rowsText(s.cols, s.keep ? s.rows.filter((_, j) => s.keep![j]) : s.rows)}` : ""}`;
  }).join("\n\n");
}
