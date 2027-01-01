import type { Card } from "ts-fsrs";
import type { Schedule } from "./cards";
import { GRADES, makeScheduler, newCard } from "./srs/scheduler";
import { ms, unbase64, type Rows, type Table } from "./backup";
import { transaction, type Db, type Row, type Value } from "./db/types";

/**
 * Merge a checked backup into this library, in one transaction.
 * Reviews, attempts and chats are only ever added. Card schedules are worked
 * out again from the joined review log. Anything edited in both places keeps
 * the later edit. A deletion wins unless the subject was used after it.
 */

export interface MergeResult {
  added: Partial<Record<Table, number>>;
  /** Subjects and sources in the file that were deleted here. The student can ask for them back. */
  deletedHere: { id: string; title: string }[];
  /** Notes and the like that were made again since the copy. The student can have the older ones. */
  older: { id: string; title: string }[];
  rescheduled: number;
  skipped: number;
}

type Review = Rows["reviews"][number];
/** What the student would miss when a new version replaced it. */
const MADE: Record<string, string> = { notes: "notes", formulas: "formula sheet", quiz: "quiz", mindmap: "mind map", podcast: "podcast", exammap: "exam map" };
const DECIDED = { suggested: 0, rejected: 1, active: 2 };

const scheduler = makeScheduler();
/** The schedule the app would have reached, had every review been made in one place. `base`: what was learned before the first of them. */
export function replay(log: Pick<Review, "uid" | "grade" | "reviewed_at">[], base?: Card): Schedule {
  const inOrder = [...log].sort((a, b) => ms(a.reviewed_at) - ms(b.reviewed_at) || (a.uid < b.uid ? -1 : 1));
  let c: Card = base ?? newCard(new Date(inOrder[0].reviewed_at));
  for (const r of inOrder) c = scheduler.next(c, new Date(ms(r.reviewed_at)), GRADES[r.grade]).card;
  return base ? { ...c, base } : c;
}

/** Later edit wins; a tie is settled the same way on every device. */
function newer<R extends object>(theirs: R, mine: R, at: keyof R): boolean {
  const d = ms(theirs[at] as string) - ms(mine[at] as string);
  return d !== 0 ? d > 0 : JSON.stringify(theirs) > JSON.stringify(mine);
}

export function mergeRows(db: Db, file: Rows, opts: { bringBack?: string[]; now?: Date } = {}): MergeResult {
  return transaction(db, () => {
    const now = (opts.now ?? new Date()).toISOString();
    const out: MergeResult = { added: {}, deletedHere: [], older: [], rescheduled: 0, skipped: 0 };
    const cache = new Map<string, ReturnType<Db["prepare"]>>();
    const q = (sql: string) => cache.get(sql) ?? (cache.set(sql, db.prepare(sql)), cache.get(sql)!);
    const insert = (t: Table, r: Row) => {
      const c = Object.keys(r);
      q(`INSERT INTO ${t} (${c.join(", ")}) VALUES (${c.map(() => "?").join(", ")})`).run(...(Object.values(r) as Value[]));
      out.added[t] = (out.added[t] ?? 0) + 1;
    };
    const ids = (sql: string) => new Set<string>(db.prepare(sql).all().map((r) => r.id));
    // A wrong clock on the other device must not win for ever.
    const cap = (t: string) => (ms(t) > ms(now) + 86_400_000 ? now : t);

    /* deletions: keep the later time of each */
    const gone = new Map<string, string>();
    for (const d of [...db.prepare("SELECT * FROM deletions").all(), ...file.deletions.map((d) => ({ ...d, deleted_at: cap(d.deleted_at) }))]) {
      const k = `${d.kind}/${d.id}`;
      if (!gone.has(k) || ms(d.deleted_at) > ms(gone.get(k)!)) gone.set(k, d.deleted_at);
    }

    /* which subjects live on: last use, on either side, against the deletion */
    const used = new Map<string, number>();
    const use = (set: string, t: string) => used.set(set, Math.max(used.get(set) ?? 0, ms(cap(t))));
    for (const s of file.study_sets) use(s.id, s.updated_at);
    for (const t of ["sources", "tutor_messages"] as const) for (const r of file[t]) use(r.study_set_id, r.created_at);
    for (const t of ["artifacts", "cards", "attempts"] as const) for (const r of file[t]) use(r.study_set_id, r.updated_at);
    const cardSet = new Map(file.cards.map((c) => [c.id, c.study_set_id]));
    for (const r of file.reviews) if (cardSet.has(r.card_id)) use(cardSet.get(r.card_id)!, r.reviewed_at);
    for (const r of db.prepare(`
      SELECT id AS s, COALESCE(updated_at, created_at) AS t FROM study_sets
      UNION ALL SELECT study_set_id, MAX(created_at) FROM sources GROUP BY 1
      UNION ALL SELECT study_set_id, MAX(created_at) FROM tutor_messages GROUP BY 1
      UNION ALL SELECT study_set_id, MAX(updated_at) FROM artifacts GROUP BY 1
      UNION ALL SELECT study_set_id, MAX(COALESCE(updated_at, created_at)) FROM cards GROUP BY 1
      UNION ALL SELECT study_set_id, MAX(COALESCE(updated_at, created_at)) FROM attempts GROUP BY 1
      UNION ALL SELECT c.study_set_id, MAX(r.reviewed_at) FROM reviews r JOIN cards c ON c.id = r.card_id GROUP BY 1`).all()) use(r.s, r.t);
    const back = new Set(opts.bringBack);
    for (const id of back) gone.delete(`sources/${id}`);
    const dead = (id: string) => gone.has(`study_sets/${id}`) && !back.has(id) && used.get(id)! <= ms(gone.get(`study_sets/${id}`)!);

    /* subjects */
    const mySets = new Map(db.prepare("SELECT id, title, subject, created_at, COALESCE(updated_at, created_at) AS updated_at FROM study_sets").all().map((r) => [r.id, { ...r }]));
    for (const s of file.study_sets) {
      if (dead(s.id)) {
        if (!mySets.has(s.id)) out.deletedHere.push({ id: s.id, title: s.title });
        continue;
      }
      const theirs = { ...s, updated_at: back.has(s.id) ? now : cap(s.updated_at) };
      const mine = mySets.get(s.id);
      if (!mine) insert("study_sets", theirs);
      else if (newer(theirs, mine, "updated_at")) {
        q("UPDATE study_sets SET title = ?, subject = ? WHERE id = ?").run(theirs.title, theirs.subject, s.id);
        q("UPDATE study_sets SET updated_at = ? WHERE id = ?").run(theirs.updated_at, s.id); // after the trigger
      }
    }
    for (const id of mySets.keys()) if (dead(id)) {
      q("DELETE FROM chunks_fts WHERE study_set_id = ?").run(id);
      q("DELETE FROM study_sets WHERE id = ?").run(id);
    }
    const titles = new Map<string, string>(db.prepare("SELECT id, title FROM study_sets").all().map((r) => [r.id, r.title]));
    const sets = new Set(titles.keys());
    // Work of a subject deleted here is left out on purpose; only the rest is a fault in the file.
    const inFile = new Set(file.study_sets.map((s) => s.id));
    const orphan = (set?: string) => { if (!set || !inFile.has(set)) out.skipped++; };

    /* sources and passages: written once, so join them; a deleted source stays deleted */
    const mySources = ids("SELECT id FROM sources");
    const fresh = new Map<string, string>();
    for (const s of file.sources) {
      if (!sets.has(s.study_set_id)) { orphan(s.study_set_id); continue; }
      if (mySources.has(s.id)) continue;
      if (gone.has(`sources/${s.id}`)) { out.deletedHere.push({ id: s.id, title: s.name }); continue; }
      insert("sources", s);
      fresh.set(s.id, s.study_set_id);
    }
    for (const [k] of gone) if (k.startsWith("sources/") && mySources.has(k.slice(8))) {
      q("DELETE FROM chunks_fts WHERE chunk_id IN (SELECT id FROM chunks WHERE source_id = ?)").run(k.slice(8));
      q("DELETE FROM sources WHERE id = ?").run(k.slice(8));
    }
    const myChunks = ids("SELECT id FROM chunks");
    for (const c of file.chunks) {
      if (fresh.get(c.source_id) !== c.study_set_id || myChunks.has(c.id)) continue;
      myChunks.add(c.id);
      insert("chunks", c);
      q("INSERT INTO chunks_fts (text, chunk_id, study_set_id) VALUES (?, ?, ?)").run(c.text, c.id, c.study_set_id);
    }

    /* pictures: written once */
    const myImages = ids("SELECT id FROM images");
    for (const i of file.images) if (sets.has(i.study_set_id) && !myImages.has(i.id)) { myImages.add(i.id); insert("images", { ...i, data: unbase64(i.data) }); }

    /* notes, tests, exam date, lesson state: later edit wins, one kind at a time */
    for (const a of file.artifacts) {
      if (!sets.has(a.study_set_id)) { orphan(a.study_set_id); continue; }
      const theirs = { ...a, updated_at: cap(a.updated_at) };
      const mine = q("SELECT study_set_id, kind, json, updated_at FROM artifacts WHERE study_set_id = ? AND kind = ?").get(a.study_set_id, a.kind);
      if (!mine) insert("artifacts", theirs);
      else if (back.has(`${a.kind}:${a.study_set_id}`)) q("UPDATE artifacts SET json = ?, updated_at = ? WHERE study_set_id = ? AND kind = ?").run(theirs.json, now, a.study_set_id, a.kind);
      else if (newer(theirs, mine, "updated_at")) q("UPDATE artifacts SET json = ?, updated_at = ? WHERE study_set_id = ? AND kind = ?").run(theirs.json, theirs.updated_at, a.study_set_id, a.kind);
      else if (MADE[a.kind] && mine.json !== theirs.json) out.older.push({ id: `${a.kind}:${a.study_set_id}`, title: `${MADE[a.kind]} of ${titles.get(a.study_set_id)}` });
    }

    /* cards: later edit wins; the schedule comes from the reviews below */
    const EDIT = ["front", "back", "steps", "tag", "citation", "status", "occlusion"] as const;
    const pick = (c: Row): Row => ({ ...Object.fromEntries(EDIT.map((k) => [k, c[k]])), updated_at: c.updated_at });
    /** Schedules as stored: dates are still text. */
    type Stored = { reps: number; due: string; last_review?: string; base?: Card };
    const touched = new Map<string, Stored>();
    for (const c of file.cards) {
      if (!sets.has(c.study_set_id)) { orphan(c.study_set_id); continue; }
      const mine = q("SELECT *, COALESCE(updated_at, created_at) AS updated_at FROM cards WHERE id = ?").get(c.id);
      const fsrs = JSON.parse(c.fsrs);
      if (!mine) {
        insert("cards", { ...c, updated_at: cap(c.updated_at), due: fsrs.due });
        touched.set(c.id, fsrs);
        continue;
      }
      if (mine.study_set_id !== c.study_set_id) { out.skipped++; continue; }
      touched.set(c.id, fsrs);
      const t: Row = { ...pick(c), updated_at: cap(c.updated_at) };
      const m = pick(mine);
      const tie = ms(t.updated_at) === ms(m.updated_at);
      const rank = DECIDED[t.status as keyof typeof DECIDED] - DECIDED[m.status as keyof typeof DECIDED];
      if (tie && rank !== 0 ? rank > 0 : newer(t, m, "updated_at")) {
        q(`UPDATE cards SET ${EDIT.map((k) => `${k} = ?`).join(", ")} WHERE id = ?`).run(...EDIT.map((k) => t[k]), c.id);
        q("UPDATE cards SET updated_at = ? WHERE id = ?").run(t.updated_at, c.id);
      }
    }

    /* reviews: join the logs, then replay the cards whose log grew */
    const uids = (t: string) => new Set<string>(db.prepare(`SELECT uid FROM ${t}`).all().map((r) => r.uid));
    const myReviews = uids("reviews");
    const grew = new Set<string>();
    for (const r of file.reviews) {
      if (!touched.has(r.card_id)) { orphan(cardSet.get(r.card_id)); continue; }
      if (myReviews.has(r.uid)) continue;
      myReviews.add(r.uid);
      insert("reviews", { ...r, reviewed_at: cap(r.reviewed_at) });
      grew.add(r.card_id);
    }
    for (const id of touched.keys()) {
      const mine: Stored = JSON.parse(q("SELECT fsrs FROM cards WHERE id = ?").get(id)!.fsrs);
      const theirs = touched.get(id)!;
      if (!grew.has(id) && theirs.reps <= mine.reps) continue;
      const log = q("SELECT uid, grade, reviewed_at FROM reviews WHERE card_id = ?").all(id) as Review[];
      // A card can have more reviews than its log only if the log was lost: then keep the later schedule.
      const base = mine.base ?? theirs.base;
      const whole = log.length >= Math.max(mine.reps, theirs.reps) - (base?.reps ?? 0) && log.length > 0;
      const next = whole ? replay(log, base) : ms(theirs.last_review ?? theirs.due) > ms(mine.last_review ?? mine.due) ? theirs : mine;
      const json = JSON.stringify(next);
      q("UPDATE cards SET fsrs = ?, due = ? WHERE id = ?").run(json, JSON.parse(json).due, id);
      out.rescheduled++;
    }

    /* attempts: added; an appeal's new mark is a later edit */
    const myAttempts = uids("attempts");
    for (const a of file.attempts) {
      if (!sets.has(a.study_set_id)) { orphan(a.study_set_id); continue; }
      if (!myAttempts.has(a.uid)) { myAttempts.add(a.uid); insert("attempts", { ...a, updated_at: cap(a.updated_at) }); continue; }
      const mine = q("SELECT correct, score, why, COALESCE(updated_at, created_at) AS updated_at FROM attempts WHERE uid = ?").get(a.uid);
      const theirs: Row = { correct: a.correct, score: a.score, why: a.why, updated_at: cap(a.updated_at) };
      if (newer(theirs, { ...mine! }, "updated_at")) {
        q("UPDATE attempts SET correct = ?, score = ?, why = ? WHERE uid = ?").run(a.correct, a.score, a.why, a.uid);
        q("UPDATE attempts SET updated_at = ? WHERE uid = ?").run(theirs.updated_at, a.uid);
      }
    }

    /* chats: added, in the order they were written */
    const myMessages = uids("tutor_messages");
    for (const m of file.tutor_messages) {
      if (!sets.has(m.study_set_id)) { orphan(m.study_set_id); continue; }
      if (!myMessages.has(m.uid)) { myMessages.add(m.uid); insert("tutor_messages", { ...m, created_at: cap(m.created_at) }); }
    }

    /* numericals: added */
    const myTries = uids("drill_tries");
    for (const t of file.drill_tries) {
      if (!myTries.has(t.uid)) { myTries.add(t.uid); insert("drill_tries", { ...t, created_at: cap(t.created_at) }); }
    }

    /* programs: the later edit wins, and what was solved on either side stays solved */
    for (const w of file.code_work) {
      const theirs: Row = { ...w, updated_at: cap(w.updated_at), passed_at: w.passed_at && cap(w.passed_at) };
      const k = `code_work/${w.id}`;
      if (gone.has(k)) {
        if (ms(theirs.updated_at) <= ms(gone.get(k)!)) continue;
        gone.delete(k); // worked on after it was deleted elsewhere
      }
      const mine = q("SELECT id, code, passes, passed_at, created_at, updated_at FROM code_work WHERE id = ?").get(w.id);
      if (!mine) { insert("code_work", theirs); continue; }
      const last = newer(theirs, { ...mine }, "updated_at") ? theirs : mine;
      const solved = [mine, theirs].filter((r) => r.passed_at).sort((a, b) => ms(b.passed_at) - ms(a.passed_at))[0];
      q("UPDATE code_work SET created_at = min(created_at, ?), code = ?, updated_at = ?, passes = ?, passed_at = ? WHERE id = ?").run(w.created_at, last.code, last.updated_at, Math.max(mine.passes, w.passes), solved?.passed_at ?? null, w.id);
    }
    for (const [k, t] of gone) if (k.startsWith("code_work/")) {
      q("DELETE FROM code_work WHERE id = ? AND updated_at <= ?").run(k.slice(10), t);
      if (q("SELECT 1 FROM code_work WHERE id = ?").get(k.slice(10))) gone.delete(k);
    }

    /* last, so our own deletes above do not count as new ones */
    db.exec("DELETE FROM deletions");
    for (const [k, t] of gone) {
      const [kind, ...rest] = k.split("/");
      q("INSERT INTO deletions VALUES (?, ?, ?)").run(kind, rest.join("/"), t);
    }
    return out;
  });
}
