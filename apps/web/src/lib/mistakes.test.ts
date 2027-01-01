import { describe, expect, it } from "vitest";
import { contents, sync } from "./backup.fixture";
import { insertCards, listCards, reviewCard } from "./cards";
import { createStudySet, openDb, recordAttempt } from "./db";
import { cardFor, mistakesOf, setWhy } from "./mistakes";
import { pattern, type Why } from "./mistakes-shared";

function library() {
  const db = openDb(":memory:");
  const { id } = createStudySet(db, "Circuits");
  const miss = (question: string, more = {}) => recordAttempt(db, { setId: id, activity: "quiz", question, correct: false, given: "my answer", expected: "right answer", ...more });
  return { db, id, miss };
}

describe("mistakes", () => {
  it("lists each question once, newest first, with what was answered", () => {
    const { db, id, miss } = library();
    miss("Q1", { given: "  first  " });
    miss("Q2");
    miss("q1 ", { given: "second" });
    recordAttempt(db, { setId: id, activity: "quiz", question: "Q3", correct: true, given: "fine" });
    expect(mistakesOf(db, id).map((m) => [m.question, m.given, m.times, m.fixed])).toEqual([["q1 ", "second", 2, false], ["Q2", "my answer", 1, false]]);
    // What was right is not worth keeping.
    expect(db.prepare("SELECT given FROM attempts WHERE question = 'Q3'").get()!.given).toBe(null);
  });

  it("is fixed by a right answer later, and open again when missed again", () => {
    const { db, id, miss } = library();
    miss("Q1");
    recordAttempt(db, { setId: id, activity: "quiz", question: "Q1", correct: true });
    expect(mistakesOf(db, id)[0].fixed).toBe(true);
    miss("Q1");
    expect(mistakesOf(db, id)[0]).toMatchObject({ fixed: false, times: 2 });
  });

  it("is fixed by its flashcard only after days, not minutes", () => {
    const { db, id, miss } = library();
    miss("Q1");
    insertCards(db, id, [{ kind: "basic", front: "Q1", back: "right", tag: "Ohm's law", origin: "mistake", status: "active" }]);
    const card = listCards(db, id, "active")[0].id;
    const t = Date.now();
    reviewCard(db, card, "good", new Date(t));
    expect(mistakesOf(db, id)[0]).toMatchObject({ fixed: false, hasCard: true, topic: "Ohm's law" });
    for (const d of [1, 4, 12, 30]) reviewCard(db, card, "good", new Date(t + d * 86_400_000));
    expect(mistakesOf(db, id)[0].fixed).toBe(true);
  });

  it("makes a card of a missed test question, once", () => {
    const { db, id, miss } = library();
    miss("Explain KCL", { activity: "test", expected: "- charge is conserved" });
    const { uid } = mistakesOf(db, id)[0];
    expect([cardFor(db, id, uid), cardFor(db, id, uid), cardFor(db, id, "nope")]).toEqual([true, false, false]);
    expect(listCards(db, id, "active").map((c) => c.back)).toEqual(["- charge is conserved"]);
  });

  it("carries the reason to another device, the later choice winning", async () => {
    const a = library();
    a.miss("Q1");
    const { uid } = mistakesOf(a.db, a.id)[0];
    const b = openDb(":memory:");
    await sync(a.db, b);
    expect(contents(b)).toEqual(contents(a.db));
    setWhy(b, a.id, uid, "slip");
    b.prepare("UPDATE attempts SET updated_at = '2099-01-01T00:00:00.000Z'").run();
    await sync(b, a.db);
    expect(mistakesOf(a.db, a.id)[0]).toMatchObject({ why: "slip", given: "my answer", expected: "right answer" });
    expect(setWhy(a.db, "another set", uid, "gap")).toBe(false);
  });

  it("says what they have in common only when there is enough to go on", () => {
    const of = (...w: (Why | null)[]) => pattern(w.map((why) => ({ why })));
    expect(of("slip", "slip", "slip", null)).toBe(null);
    expect(of("slip", "slip", "gap", "gap")).toBe(null);
    expect(of("slip", "slip", "slip", "gap", null)).toEqual({ why: "slip", n: 3, of: 4 });
  });
});
