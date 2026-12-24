import { expect, it } from "vitest";
import { insertCards } from "./cards";
import { addSource, createStudySet, openDb, saveArtifact } from "./db";
import { buildPlan } from "./exam";
import { byUrgency, homeTasks, peekFor, todayFor, weekAhead } from "./today";

const now = new Date(2026, 11, 23, 9);
const kinds = (t: { tasks: { kind: string }[] }) => t.tasks.map((x) => x.kind);

it("walks a new subject from adding material to daily work", () => {
  const db = openDb(":memory:");
  const set = createStudySet(db, "Fluids");
  expect(kinds(todayFor(db, set, now))).toEqual(["setup"]);
  addSource(db, set.id, "text", "Notes", [{ locator: "p. 1", text: "Bernoulli" }]);
  expect(todayFor(db, set, now).tasks[0].kind).toBe("pick");
  insertCards(db, set.id, [{ kind: "basic", front: "Bernoulli?", back: "Energy", tag: "Bernoulli", status: "active" }], now);
  const t = todayFor(db, set, now);
  expect(kinds(t)).toEqual(["new", "tutor", "quiz"]);
  expect(t.tasks[1].topic).toBe("Bernoulli");
  expect(t.daysLeft).toBeNull();
});

it("puts the nearest exam first, in full, and ignores one that has passed", () => {
  const db = openDb(":memory:");
  const exam = (title: string, date: string | null) => {
    const s = createStudySet(db, title);
    insertCards(db, s.id, [{ kind: "basic", front: title, back: "x", tag: "T", status: "active" }], now);
    if (date) saveArtifact(db, s.id, "exam", { date, minutesPerDay: 90, mockMinutes: 60 });
    return todayFor(db, s, now);
  };
  const sets = [exam("none", null), exam("past", "2026-12-01"), exam("later", "2027-01-20"), exam("soon", "2026-12-30")];
  expect(byUrgency(sets).map((s) => s.title)).toEqual(["soon", "later", "none", "past"]);
  const list = homeTasks(sets);
  expect(list.filter((x) => x.set.title === "soon")).toHaveLength(sets[3].tasks.length);
  expect(list.filter((x) => x.set.title === "later")).toHaveLength(1);

  const week = weekAhead(sets);
  expect(week.map((d) => d.date)).toEqual(["2026-12-24", "2026-12-25", "2026-12-26", "2026-12-27", "2026-12-28", "2026-12-29"]);
  expect(week[0].study).toEqual(["soon", "later"]);
  expect(week.flatMap((d) => d.mocks)).toEqual(["soon"]);
  expect(week[0].minutes).toBe(sets[3].next[0].minutes + sets[2].next[0].minutes);
  expect(weekAhead([sets[3], exam("sooner", "2026-12-28")]).map((d) => d.exams)).toEqual([[], [], [], [], ["sooner"], []]);
  expect(weekAhead(sets.slice(0, 2))).toEqual([]);
});

it("shows a formula that matches the topic, else a card", () => {
  const db = openDb(":memory:");
  const set = createStudySet(db, "Circuits");
  expect(peekFor(db, set.id)).toBeNull();
  insertCards(db, set.id, [{ kind: "basic", front: "State KCL", back: "x", status: "active" }], new Date(0));
  expect(peekFor(db, set.id)).toEqual({ kind: "card", front: "State KCL" });
  saveArtifact(db, set.id, "formulas", { formulas: [{ name: "Ohm's law", latex: "V=IR" }, { name: "Thevenin voltage", latex: "V_{th}" }] });
  expect(peekFor(db, set.id, "Thevenin's Theorem")).toMatchObject({ latex: "V_{th}" });
});

it("does not give today the same kind of practice every day", () => {
  const today = (d: number) => buildPlan({ date: "2026-12-30", minutesPerDay: 90, mockMinutes: 60 }, { today: new Date(2026, 11, d), duePerDay: [], newCards: 0, topics: [{ topic: "T", cards: 4, weak: 4 }], hasFormulas: false })[0].tasks.map((t) => t.kind);
  expect(today(23)).toContain("tutor");
  expect(today(24)).toContain("solve");
});
