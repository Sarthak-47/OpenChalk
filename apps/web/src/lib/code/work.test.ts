import { describe, expect, it } from "vitest";
import { contents, sync } from "../backup.fixture";
import { openDb } from "../db";
import { migrate } from "../db/migrate";
import { helpMessages } from "./help";
import { PROBLEMS, problemById } from "./problems";
import { allWork, deleteWork, dueAt, getWork, passWork, saveWork } from "./work";

const day = (n: number) => new Date(Date.UTC(2027, 0, n, 12));
const library = () => {
  const db = openDb(":memory:");
  migrate(db);
  return db;
};

describe("what the student wrote", () => {
  it("comes back after longer and longer gaps, and only a pass that was due counts", () => {
    const db = library();
    saveWork(db, "two-sum", "x", day(1));
    expect(dueAt(getWork(db, "two-sum")!)).toBe(null);
    expect(passWork(db, "two-sum", "y", false, day(1)).passes).toBe(1);
    expect(dueAt(getWork(db, "two-sum")!)).toBe(day(4).getTime());
    expect(passWork(db, "two-sum", "z", false, day(2)).passes).toBe(1);
    expect(getWork(db, "two-sum")).toMatchObject({ code: "z", passed_at: day(1).toISOString() });
    expect(passWork(db, "two-sum", "z", false, day(5)).passes).toBe(2);
    expect(dueAt(getWork(db, "two-sum")!)).toBe(day(15).getTime());
    // Solved with the answer in view: again tomorrow.
    expect(dueAt(passWork(db, "bfs", "b", true, day(1)))).toBe(day(2).getTime());
  });

  it("joins two devices: the later code, and everything solved on either", async () => {
    const a = library(), b = library();
    passWork(a, "bfs", "from a", false, day(1));
    saveWork(b, "bfs", "from b", day(2));
    saveWork(a, "own-1", "mine", day(1));
    await sync(a, b);
    expect(getWork(b, "bfs")).toMatchObject({ code: "from b", passes: 1, passed_at: day(1).toISOString() });
    await sync(b, a);
    expect(allWork(a)).toEqual(allWork(b));
    await sync(b, a);
    expect(allWork(a)).toEqual(allWork(b));
  });

  it("stays deleted on both, unless it was worked on afterwards", async () => {
    const a = library(), b = library();
    saveWork(a, "own-1", "one", day(1));
    saveWork(a, "own-2", "two", day(1));
    await sync(a, b);
    deleteWork(b, "own-1");
    deleteWork(b, "own-2");
    saveWork(a, "own-2", "two, later", new Date(Date.now() + 1000));
    await sync(b, a);
    expect(allWork(a).map((w) => w.id)).toEqual(["own-2"]);
    await sync(a, b);
    expect(allWork(b).map((w) => w.code)).toEqual(["two, later"]);
    expect(contents(a).gone).toEqual(contents(b).gone);
  });
});

describe("the tutor on a program", () => {
  it("is given the facts and numbered lines, and never the answer", () => {
    for (const p of PROBLEMS) for (const kind of ["wrong", "step", "ask"] as const) {
      const all = helpMessages({ kind, code: p.start, facts: "It gave: 3", question: "Why?", problem: p }).map((m) => m.content).join("\n");
      expect(all).not.toContain(p.solution.trim());
      expect(all).toContain("It gave: 3");
      expect(all).toContain("  1 ");
    }
    const own = helpMessages({ kind: "ask", code: "print(1)", question: "What?" })[0].content;
    expect(own).not.toContain("The task:");
    expect(problemById("nothing")).toBeUndefined();
  });
});
