import { transaction, type Db } from "./types";

/**
 * Numbered steps, tracked in PRAGMA user_version. Each step and its new number
 * commit together, so a crash leaves the library at a whole version.
 * Never edit a step that has shipped; add another.
 */

/** 128 bits of a non-cryptographic hash: the same old row gets the same uid on every device. */
export function stableId(prefix: string, text: string): string {
  let out = "";
  for (let seed = 1; seed <= 4; seed++) {
    let h1 = 0xdeadbeef ^ seed, h2 = 0x41c6ce57 ^ seed;
    for (let i = 0; i < text.length; i++) {
      const c = text.charCodeAt(i);
      h1 = Math.imul(h1 ^ c, 2654435761);
      h2 = Math.imul(h2 ^ c, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    out += (h1 >>> 0).toString(16).padStart(8, "0");
  }
  return `${prefix}-${out}`;
}

const NOW = "strftime('%Y-%m-%dT%H:%M:%fZ','now')";

function addColumn(db: Db, table: string, name: string, type: string) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
  if (!cols.some((c) => c.name === name)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${type}`);
}

/** Old rows get an id worked out from what never changes in them (an appeal can change an attempt's mark). */
function backfill(db: Db, table: string, prefix: string, stable: string[]) {
  const seen = new Map<string, number>();
  const set = db.prepare(`UPDATE ${table} SET uid = ? WHERE id = ?`);
  for (const r of db.prepare(`SELECT id, ${stable.join(", ")} FROM ${table} WHERE uid IS NULL ORDER BY id`).all()) {
    const key = JSON.stringify(stable.map((c) => r[c]));
    const n = seen.get(key) ?? 0;
    seen.set(key, n + 1);
    set.run(stableId(prefix, `${key}#${n}`), r.id);
  }
}

export const STEPS: ((db: Db) => void)[] = [
  // 1: libraries from before numbered versions.
  (db) => {
    addColumn(db, "sources", "is_paper", "INTEGER NOT NULL DEFAULT 0");
    addColumn(db, "cards", "occlusion", "TEXT");
  },
  // 2: what merging two copies needs. Triggers do the bookkeeping, so no caller can forget it.
  (db) => {
    addColumn(db, "study_sets", "updated_at", "TEXT");
    addColumn(db, "cards", "updated_at", "TEXT");
    addColumn(db, "attempts", "updated_at", "TEXT");
    for (const t of ["reviews", "attempts", "tutor_messages"]) addColumn(db, t, "uid", "TEXT");
    backfill(db, "reviews", "r", ["card_id", "reviewed_at", "grade"]);
    backfill(db, "attempts", "a", ["study_set_id", "activity", "question", "confidence", "created_at"]);
    backfill(db, "tutor_messages", "m", ["study_set_id", "thread", "role", "content", "created_at"]);
    db.exec(`CREATE TABLE IF NOT EXISTS deletions (kind TEXT NOT NULL, id TEXT NOT NULL, deleted_at TEXT NOT NULL, PRIMARY KEY (kind, id))`);
    for (const t of ["reviews", "attempts", "tutor_messages"]) {
      db.exec(`CREATE UNIQUE INDEX IF NOT EXISTS ${t}_uid ON ${t}(uid);
        CREATE TRIGGER IF NOT EXISTS ${t}_new AFTER INSERT ON ${t} WHEN NEW.uid IS NULL
        BEGIN UPDATE ${t} SET uid = lower(hex(randomblob(16))) WHERE id = NEW.id; END;`);
    }
    // Without this, working out schedules reads every review once per card.
    db.exec("CREATE INDEX IF NOT EXISTS reviews_card ON reviews(card_id)");
    db.exec(`
      CREATE TRIGGER IF NOT EXISTS study_sets_edit AFTER UPDATE OF title, subject ON study_sets
        BEGIN UPDATE study_sets SET updated_at = ${NOW} WHERE id = NEW.id; END;
      CREATE TRIGGER IF NOT EXISTS cards_edit AFTER UPDATE OF front, back, steps, tag, citation, status, occlusion ON cards
        BEGIN UPDATE cards SET updated_at = ${NOW} WHERE id = NEW.id; END;
      CREATE TRIGGER IF NOT EXISTS attempts_edit AFTER UPDATE OF correct, score ON attempts
        BEGIN UPDATE attempts SET updated_at = ${NOW} WHERE id = NEW.id; END;
      CREATE TRIGGER IF NOT EXISTS study_sets_gone AFTER DELETE ON study_sets
        BEGIN INSERT INTO deletions VALUES ('study_sets', OLD.id, ${NOW}) ON CONFLICT DO UPDATE SET deleted_at = excluded.deleted_at; END;
      CREATE TRIGGER IF NOT EXISTS sources_gone AFTER DELETE ON sources WHEN EXISTS (SELECT 1 FROM study_sets WHERE id = OLD.study_set_id)
        BEGIN INSERT INTO deletions VALUES ('sources', OLD.id, ${NOW}) ON CONFLICT DO UPDATE SET deleted_at = excluded.deleted_at; END;`);
  },
  // 3: Python the student wrote. The id is a practice problem's, or "own-…" for a program of their own.
  (db) => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS code_work (
        id TEXT PRIMARY KEY,
        code TEXT NOT NULL,
        passes INTEGER NOT NULL DEFAULT 0,
        passed_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TRIGGER IF NOT EXISTS code_work_gone AFTER DELETE ON code_work
        BEGIN INSERT INTO deletions VALUES ('code_work', OLD.id, ${NOW}) ON CONFLICT DO UPDATE SET deleted_at = excluded.deleted_at; END;`);
  },
  // 4: what a mistake was: what the student said, the right answer, and why it went wrong in their own view.
  (db) => {
    for (const c of ["given", "expected", "why"]) addColumn(db, "attempts", c, "TEXT");
    db.exec(`
      DROP TRIGGER IF EXISTS attempts_edit;
      CREATE TRIGGER attempts_edit AFTER UPDATE OF correct, score, why ON attempts
        BEGIN UPDATE attempts SET updated_at = ${NOW} WHERE id = NEW.id; END;`);
  },
  // 5: numericals the student answered. Only ever added to, so two devices join without a clash.
  (db) => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS drill_tries (
        uid TEXT PRIMARY KEY,
        drill TEXT NOT NULL,
        level INTEGER NOT NULL,
        number INTEGER NOT NULL,
        correct INTEGER NOT NULL,
        helped INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS drill_tries_by_drill ON drill_tries (drill, created_at);`);
  },
];
export const SCHEMA_VERSION = STEPS.length;

export class NewerLibrary extends Error {
  constructor() {
    super("Your library was last used with a newer version of OpenChalk. Reload the page, or update the app.");
  }
}

export const versionOf = (db: Db): number => Number(db.prepare("PRAGMA user_version").get()!.user_version);

/** `before` runs once, only when something will change: save a copy there. */
export function migrate(db: Db, steps = STEPS, before?: (from: number) => void): void {
  const from = versionOf(db);
  if (from > steps.length) throw new NewerLibrary();
  if (from === steps.length) return;
  before?.(from);
  for (let v = from; v < steps.length; v++)
    transaction(db, () => {
      // Another process may have done it while this one waited for the lock.
      if (versionOf(db) > v) return;
      steps[v](db);
      db.exec(`PRAGMA user_version = ${v + 1}`);
    });
}
