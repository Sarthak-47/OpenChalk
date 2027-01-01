/* eslint-disable @typescript-eslint/no-explicit-any -- rows as SQLite gives them */
import { describe, expect, it } from "vitest";
import { getCard, insertCards, listCards, reviewCard, setCardStatus } from "./cards";
import { addSource, addTutorMessage, createStudySet, deleteSource, deleteStudySet, getArtifact, openDb, recordAttempt, remarkAttempt, saveArtifact, searchChunks } from "./db";
import { readBackup, writeBackup } from "./backup";
import { mergeRows, replay } from "./merge";
import { migrate } from "./db/migrate";
import { contents, copyFileSync, firstVersion, oldLibrary, sync, tmp, twoDevices } from "./backup.fixture";

const at = (s: string) => new Date(s);
const count = (db: any, t: string) => db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get().n;

describe("replay", () => {
  it("gives the exact schedule the app's own reviewCard reached, for 300 random histories", () => {
    const db = openDb(":memory:");
    const set = createStudySet(db, "S").id;
    insertCards(db, set, Array.from({ length: 300 }, (_, i) => ({ kind: "basic" as const, front: `f${i}`, back: "b", status: "active" as const })), at("2026-01-01T00:00:00Z"));
    let seed = 7;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (const c of listCards(db, set)) {
      let t = Date.parse("2026-01-01T08:00:00Z");
      for (let i = 0, n = 1 + Math.floor(rnd() * 15); i < n; i++) {
        t += rnd() < 0.3 ? rnd() * 9e6 : rnd() * 20 * 864e5;
        reviewCard(db, c.id, (["again", "hard", "good", "easy"] as const)[Math.floor(rnd() * 4)], new Date(Math.floor(t)));
      }
    }
    migrate(db);
    for (const c of listCards(db, set)) {
      const log = db.prepare("SELECT uid, grade, reviewed_at FROM reviews WHERE card_id = ?").all(c.id) as any[];
      expect(JSON.parse(JSON.stringify(replay(log.reverse())))).toEqual(JSON.parse(JSON.stringify(c.fsrs)));
    }
  });
});

describe("merge", () => {
  it("into an empty library gives everything back, and search works", async () => {
    const d = await twoDevices();
    expect(contents(d.b)).toEqual(contents(d.a));
    expect(searchChunks(d.b, d.set, "Kirchhoff")).toHaveLength(1);
    expect(count(d.b, "settings")).toBe(0);
  });

  it("both sides reviewed the same card: keeps every review, both reach the schedule of one device", async () => {
    const d = await twoDevices();
    const other = listCards(d.a, d.set, "active")[1].id;
    reviewCard(d.a, d.card, "again", at("2026-01-10T09:00:00Z"));
    reviewCard(d.b, d.card, "good", at("2026-01-08T09:00:00Z"));
    reviewCard(d.b, d.card, "easy", at("2026-01-12T09:00:00Z"));
    reviewCard(d.b, other, "good", at("2026-01-08T09:05:00Z"));
    const res = await sync(d.a, d.b);
    await sync(d.b, d.a);
    expect(res.added.reviews).toBe(1);
    expect(count(d.a, "reviews")).toBe(6);
    expect(contents(d.a)).toEqual(contents(d.b));
    const one = oldLibrary();
    for (const [g, t] of [["good", "08"], ["again", "10"], ["easy", "12"]] as const) reviewCard(one.db, one.card, g, at(`2026-01-${t}T09:00:00Z`));
    expect(getCard(d.a, d.card)!.fsrs).toEqual(getCard(one.db, one.card)!.fsrs);
  });

  it("the same backup imported twice changes nothing the second time", async () => {
    const d = await twoDevices();
    reviewCard(d.a, d.card, "good", at("2026-01-10T09:00:00Z"));
    const file = await writeBackup(d.a, "a");
    mergeRows(d.b, (await readBackup(file)).rows);
    const before = contents(d.b);
    const again = mergeRows(d.b, (await readBackup(file)).rows);
    expect(again).toEqual({ added: {}, deletedHere: [], older: [], rescheduled: 0, skipped: 0 });
    expect(contents(d.b)).toEqual(before);
  });

  it("importing an old backup never takes newer work back", async () => {
    const d = await twoDevices();
    const old = await writeBackup(d.a, "a");
    reviewCard(d.a, d.card, "good", at("2026-01-10T09:00:00Z"));
    saveArtifact(d.a, d.set, "exam", { date: "2026-06-01", minutesPerDay: 60, mockMinutes: 60 });
    d.a.exec("UPDATE artifacts SET updated_at = '2030-01-01 00:00:00'");
    const before = contents(d.a);
    mergeRows(d.a, (await readBackup(old)).rows);
    expect(contents(d.a)).toEqual(before);
  });

  it("one side deleted a subject the other did not touch: it goes on both", async () => {
    const d = await twoDevices();
    deleteStudySet(d.a, d.set);
    d.a.exec("UPDATE deletions SET deleted_at = '2099-01-01T00:00:00Z'"); // capped to now, still after every use
    expect(count(d.a, "deletions")).toBe(1); // sources removed with it leave no mark of their own
    await sync(d.a, d.b, { now: at("2027-06-01T00:00:00Z") });
    expect([count(d.b, "study_sets"), count(d.b, "cards"), count(d.b, "reviews"), count(d.b, "chunks_fts")]).toEqual([0, 0, 0, 0]);
  });

  it("one side deleted a subject the other went on studying: it stays, with all its work, on both", async () => {
    const d = await twoDevices();
    deleteStudySet(d.a, d.set);
    d.a.exec("UPDATE deletions SET deleted_at = '2027-02-01T00:00:00Z'");
    d.b.exec(`UPDATE study_sets SET updated_at = '2026-01-01T00:00:00Z'`);
    reviewCard(d.b, d.card, "good", at("2027-02-03T09:00:00Z"));
    const now = { now: at("2027-02-04T00:00:00Z") };
    await sync(d.a, d.b, now);
    await sync(d.b, d.a, now);
    expect(count(d.b, "reviews")).toBe(3);
    expect(contents(d.a)).toEqual(contents(d.b));
  });

  it("restoring after deleting by mistake: says so, and brings it back only when asked", async () => {
    const d = await twoDevices();
    const file = await writeBackup(d.a, "a");
    deleteStudySet(d.a, d.set);
    const later = { now: new Date(Date.now() + 60_000) };
    d.a.exec(`UPDATE deletions SET deleted_at = '${new Date(Date.now() + 5_000).toISOString()}'`);
    const first = mergeRows(d.a, (await readBackup(file)).rows, later);
    expect(first.deletedHere).toEqual([{ id: d.set, title: "Circuits" }]);
    expect(first.skipped).toBe(0); // left out on purpose is not a fault
    expect(count(d.a, "study_sets")).toBe(0);
    mergeRows(d.a, (await readBackup(file)).rows, { ...later, bringBack: [d.set] });
    expect(count(d.a, "reviews")).toBe(2);
    await sync(d.a, d.b, later); // and the deletion does not come back from the other device
    await sync(d.b, d.a, later);
    expect([count(d.a, "sources"), count(d.b, "sources"), count(d.b, "reviews")]).toEqual([1, 1, 2]);
  });

  it("offers a deleted source and the notes that were replaced, and brings them back when asked", async () => {
    const d = await twoDevices();
    saveArtifact(d.a, d.set, "notes", { level: "exam", generatedAt: "x", sections: [] });
    d.a.exec("UPDATE artifacts SET updated_at = '2026-01-01T00:00:00Z'");
    const file = (await readBackup(await writeBackup(d.a, "a"))).rows;
    deleteSource(d.a, d.src);
    saveArtifact(d.a, d.set, "notes", { level: "standard", generatedAt: "y", sections: [] });
    const first = mergeRows(d.a, file);
    expect(first.deletedHere).toEqual([{ id: d.src, title: "lec1.pdf" }]);
    expect(first.older).toEqual([{ id: `notes:${d.set}`, title: "notes of Circuits" }]);
    expect(count(d.a, "sources")).toBe(0);
    expect(getArtifact(d.a, d.set, "notes")).toMatchObject({ level: "standard" });
    mergeRows(d.a, file, { bringBack: [d.src, `notes:${d.set}`] });
    expect(searchChunks(d.a, d.set, "Kirchhoff")).toHaveLength(1);
    expect(getArtifact(d.a, d.set, "notes")).toMatchObject({ level: "exam" });
    expect(mergeRows(d.a, file)).toMatchObject({ deletedHere: [], older: [] }); // and it stays
    expect(count(d.a, "sources")).toBe(1);
  });

  it("a deleted source goes on both sides, from search too", async () => {
    const d = await twoDevices();
    deleteSource(d.a, d.src);
    await sync(d.b, d.a);
    await sync(d.a, d.b);
    expect([count(d.a, "sources"), count(d.b, "sources")]).toEqual([0, 0]);
    expect(searchChunks(d.b, d.set, "Kirchhoff")).toHaveLength(0);
  });

  it("card decisions, appeals, exam date and chats", async () => {
    const d = await twoDevices();
    const s = listCards(d.a, d.set, "suggested")[0].id;
    setCardStatus(d.b, s, "active");
    remarkAttempt(d.b, { setId: d.set, activity: "quiz", question: "q1", correct: true, score: 0.9 });
    recordAttempt(d.a, { setId: d.set, activity: "quiz", question: "q2", correct: true });
    addTutorMessage(d.a, d.set, "main", "user", "from a");
    addTutorMessage(d.b, d.set, "main", "user", "from b");
    saveArtifact(d.b, d.set, "exam", { date: "2026-07-01", minutesPerDay: 60, mockMinutes: 60 });
    d.b.exec("UPDATE artifacts SET updated_at = datetime('now', '+1 minute')");
    d.b.exec("UPDATE cards SET updated_at = datetime('now', '+1 minute') WHERE updated_at > created_at OR status = 'active'; UPDATE attempts SET updated_at = datetime('now', '+1 minute')");
    await sync(d.a, d.b);
    await sync(d.b, d.a);
    expect(contents(d.a)).toEqual(contents(d.b));
    expect(getCard(d.a, s)!.status).toBe("active");
    expect(getArtifact(d.a, d.set, "exam")).toEqual({ date: "2026-07-01", minutesPerDay: 60, mockMinutes: 60 });
    expect(d.a.prepare("SELECT question, correct FROM attempts ORDER BY question").all().map((r) => ({ ...r }))).toEqual([{ question: "q1", correct: 1 }, { question: "q2", correct: 1 }]);
    expect(count(d.a, "tutor_messages")).toBe(4);
  });

  it("older app version: one old library copied to two devices, updated on each, joins without doubles", async () => {
    const f1 = tmp(), f2 = tmp();
    const o = oldLibrary(f1);
    for (let i = 0; i < 2; i++) o.db.prepare("INSERT INTO attempts (study_set_id, activity, question, correct) VALUES (?, 'quiz', 'same', 1)").run(o.set); // two identical rows are two attempts
    o.db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
    o.db.close();
    copyFileSync(f1, f2);
    const [a, b] = [firstVersion(f1), firstVersion(f2)];
    remarkAttempt(b, { setId: o.set, activity: "quiz", question: "q1", correct: true, score: 1 }); // before updating
    reviewCard(b, o.card, "good", at("2026-02-01T00:00:00Z"));
    migrate(a); migrate(b);
    await sync(a, b); await sync(b, a);
    expect(contents(a)).toEqual(contents(b));
    expect([count(a, "reviews"), count(a, "attempts"), count(a, "tutor_messages")]).toEqual([3, 3, 2]);
    a.close(); b.close();
  });

  it("three devices, random work, random order of syncing: all end the same and no review is lost", async () => {
    for (let run = 1; run <= 25; run++) {
      let seed = run * 7919;
      const rnd = (n: number) => (seed = (seed * 16807) % 2147483647) % n;
      const d = await twoDevices();
      const c = openDb(":memory:"); migrate(c); await sync(d.a, c);
      const all = [d.a, d.b, c];
      let made = 2, t = Date.parse("2026-02-01T00:00:00Z");
      for (let i = 0; i < 40; i++) {
        const db = all[rnd(3)], cards = listCards(db, d.set, "active");
        t += rnd(864e5);
        switch (rnd(6)) {
          case 0: case 1: case 2: reviewCard(db, cards[rnd(cards.length)].id, (["again", "hard", "good", "easy"] as const)[rnd(4)], new Date(t)); made++; break;
          case 3: insertCards(db, d.set, [{ kind: "basic", front: `new ${i}`, back: "b", status: "active" }]); break;
          case 4: addSource(db, d.set, "text", `s${i}`, [{ locator: "1", text: `text ${i}` }]); break;
          case 5: await sync(db, all[rnd(3)]);
        }
      }
      for (let k = 0; k < 2; k++) for (const x of all) for (const y of all) if (x !== y) await sync(x, y);
      expect(count(d.a, "reviews")).toBe(made);
      expect(contents(d.a)).toEqual(contents(d.b));
      expect(contents(c)).toEqual(contents(d.b));
    }
  });
});
