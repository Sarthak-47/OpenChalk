import { describe, expect, it } from "vitest";
import { sync } from "../backup.fixture";
import { openDb } from "../db";
import { migrate } from "../db/migrate";
import { coursesFor } from "./courses";
import { helpMessages } from "./help";
import { DRILLS, drillById } from ".";
import { question, shown } from "./check";
import { addTry, allTries, freshNumber, levelFor, pickNext, standing, triesOf, type Try } from "./tries";
import type { Level } from "./types";

const day = (n: number) => new Date(Date.UTC(2026, 0, n, 12));
const library = () => {
  const db = openDb(":memory:");
  migrate(db);
  return db;
};
/** "2+ 2- 3h": level, and right, wrong or right with help, one on each day. */
const log = (s: string): Try[] => s.split(" ").filter(Boolean).map((w, i) => ({ drill: "crc", level: Number(w[0]) as Level, number: i + 1, correct: Number(w[1] !== "-"), helped: Number(w[1] === "h"), created_at: day(i + 1).toISOString() }));

describe("how the student stands", () => {
  it("calls two in a row without help solid, but not warm-ups", () => {
    expect(standing([]).state).toBe("new");
    expect(standing(log("2+")).state).toBe("going");
    expect(standing(log("1+ 1+")).state).toBe("going");
    expect(standing(log("2+ 2h")).state).toBe("going");
    expect(standing(log("2+ 2+ 2-")).state).toBe("wrong");
    expect(standing(log("2- 2+ 2+"))).toMatchObject({ state: "solid", asked: 3, right: 2, due: day(6).getTime() });
    expect(standing(log("2- 2+ 2+ 3+")).due).toBe(day(14).getTime());
  });
  it("moves up after two right and down after two misses", () => {
    expect(["", "2+", "2+ 2+", "2+ 2h", "2-", "2- 2-", "1+ 1+", "1- 1-", "3+ 3+", "3- 3-", "2+ 2+ 3+", "1+ 1+ 2+"].map((s) => levelFor(log(s)))).toEqual([2, 2, 3, 2, 2, 1, 2, 1, 3, 2, 3, 2]);
  });
  it("never asks a question twice, and mixes the kinds", () => {
    expect(freshNumber(log("2+ 2+ 3+"), 2)).toBe(3);
    expect(freshNumber(log("2+ 2+ 3+"), 1)).toBe(1);
    const ids = ["a", "b", "c", "d", "e"], tries = new Map([["a", log("2-")], ["b", log("2+ 2+")], ["c", log("2+")]].map(([k, v]) => [k as string, (v as Try[]).map((t) => ({ ...t, drill: k as string }))]));
    expect(pickNext(ids, tries, undefined, day(3).getTime())).toBe("a");
    expect(pickNext(ids, tries, undefined, day(1).getTime() + 6e5)).toBe("d");
    expect(pickNext(["a", "b"], tries, "a", day(3).getTime())).toBe("b");
    expect(pickNext(["a"], tries, "a")).toBe(undefined);
  });
  it("is the same on two devices", async () => {
    const a = library(), b = library();
    addTry(a, { drill: "crc", level: 2, number: 1, correct: 1, helped: 0 }, day(1));
    addTry(b, { drill: "crc", level: 2, number: 1, correct: 0, helped: 1 }, day(2));
    addTry(b, { drill: "vlsm", level: 3, number: 1, correct: 1, helped: 0 }, day(3));
    await sync(a, b);
    await sync(b, a);
    await sync(b, a);
    expect(triesOf(a, "crc")).toHaveLength(2);
    expect(JSON.stringify([...allTries(a)])).toBe(JSON.stringify([...allTries(b)]));
  });
});

describe("around the questions", () => {
  it("knows the courses behind a subject's name", () => {
    const courses = new Set(DRILLS.map((d) => d.course));
    const all = "operating systems, computer networks, dbms, dsa, coa, digital logic, ml, maths, circuits";
    expect(new Set(coursesFor(all))).toEqual(courses);
    expect(coursesFor("Operating Systems")).toEqual(["Operating systems"]);
    expect(coursesFor("Network Theory")).toEqual(["Electrical circuits"]);
    expect(coursesFor("Neural Networks")).not.toContain("Electrical circuits");
    expect(coursesFor("Organic chemistry")).toEqual([]);
  });
  it("tells the tutor the worked solution, and to keep the answer back until it is open", () => {
    const drill = drillById("cpu-scheduling")!, made = question(drill, 2, 5);
    const [system, user] = helpMessages({ kind: "wrong", drill, level: 2, number: 5, typed: ["1", ""] });
    expect(system.content).toContain("Never tell them the final answers");
    expect(user.content).toContain(`${made.asks[0].label}: ${shown(made.asks[0])}. The student wrote: 1 (wrong)`);
    const step = helpMessages({ kind: "step", drill, level: 2, number: 5, step: 0 });
    expect(step[0].content).not.toContain("Never tell them");
    expect(step[1].content).toContain(made.steps[0].title);
    expect(step[1].content).not.toContain(`2. ${made.steps[1].title}`);
  });
});
