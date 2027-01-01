import { beforeEach, describe, expect, it } from "vitest";
import { dueCards, insertCards, listCards, reviewCard } from "./cards";
import { createStudySet, openDb } from "./db";
import { todayFor } from "./today";

const db = openDb(":memory:");
const day = (n: number, hour = 9) => new Date(2026, 11, n, hour);
let set: ReturnType<typeof createStudySet>;
const add = (names: string[], at: Date) => insertCards(db, set.id, names.map((n) => ({ kind: "basic", front: n, back: "b", status: "active" }) as never), at);
const learn = (name: string, at: Date) => reviewCard(db, listCards(db, set.id).find((c) => c.front === name)!.id, "easy", at);
beforeEach(() => {
  set = createStudySet(db, "Cards");
});

describe("a sitting", () => {
  it("has the reviews before new cards, however long the new ones have waited", () => {
    add(Array.from({ length: 100 }, (_, i) => `new ${i}`), day(1));
    add(["old friend"], day(2));
    learn("old friend", day(2));
    const sitting = dueCards(db, set.id, day(25));
    expect(sitting[0].front).toBe("old friend");
    expect(sitting).toHaveLength(11);
  });
  it("takes no new cards when the reviews already fill it", () => {
    const names = Array.from({ length: 60 }, (_, i) => `seen ${i}`);
    add([...names, "new"], day(1));
    for (const n of names) learn(n, day(1));
    const sitting = dueCards(db, set.id, day(28));
    expect(sitting).toHaveLength(50);
    expect(sitting.every((c) => c.mastery !== "unfamiliar")).toBe(true);
  });
});

it("counts the same reviews on the subject's page as in its plan", () => {
  add(["a", "b", "c", "never seen"], day(1));
  for (const n of ["a", "b", "c"]) learn(n, day(1));
  const today = todayFor(db, set, day(28));
  expect(today).toMatchObject({ due: 3, newCards: 1 });
  expect(today.tasks.find((t) => t.kind === "review")?.title).toBe("Review 3 due flashcards");
});
