import { describe, expect, it } from "vitest";
import { buildPlan, daysUntil, duePerDay, mockQuestionCount, topicStats, type ExamInfo } from "./exam";

const today = new Date(2026, 11, 1); // 1 Dec 2026
const info = (date: string, minutesPerDay = 90): ExamInfo => ({ date, minutesPerDay, mockMinutes: 60 });
const topics = topicStats([
  ...Array(6).fill({ tag: "Thevenin", mastery: "unfamiliar" }),
  ...Array(4).fill({ tag: "KCL", mastery: "mastered" }),
  { tag: "Power", mastery: "learning" },
  { tag: "Power", mastery: "familiar" },
]);

describe("exam plan", () => {
  it("counts days and ranks the weakest topics first", () => {
    expect(daysUntil("2026-12-15", today)).toBe(14);
    expect(topics.map((t) => t.topic)).toEqual(["Thevenin", "Power", "KCL"]);
  });

  it("schedules mocks, a debrief, a light last day and spreads new cards", () => {
    const plan = buildPlan(info("2026-12-15"), { today, duePerDay: [12, 3], newCards: 24, topics, hasFormulas: true });
    expect(plan).toHaveLength(15);
    expect(plan[0].label).toMatch(/^Today · 14 days to go/);
    expect(plan[0].tasks[0]).toMatchObject({ kind: "review", title: "Review 12 due flashcards" });
    const mocks = plan.filter((d) => d.tasks.some((t) => t.kind === "mock")).map((d) => d.daysLeft);
    expect(mocks).toEqual([7, 3]);
    expect(plan.find((d) => d.daysLeft === 2)?.tasks.some((t) => t.kind === "debrief")).toBe(true);
    const learned = plan.flatMap((d) => d.tasks).filter((t) => t.kind === "new").map((t) => Number(t.title.match(/\d+/)?.[0]));
    expect(learned.reduce((a, b) => a + b, 0)).toBe(24);
    expect(plan.at(-1)).toMatchObject({ label: "Exam day" });
    expect(plan.at(-2)?.tasks.some((t) => t.kind === "new" || t.kind === "mock")).toBe(false);
    // Weakest topic comes up first and most often.
    const focus = plan.flatMap((d) => d.tasks).filter((t) => t.kind === "quiz" && t.topic).map((t) => t.topic);
    expect(focus[0]).toBe("Thevenin");
    expect(focus.filter((t) => t === "Thevenin").length).toBeGreaterThan(focus.filter((t) => t === "KCL").length);
  });

  it("fits a short day by dropping optional work, never reviews", () => {
    const plan = buildPlan(info("2026-12-20", 20), { today, duePerDay: [30], newCards: 50, topics, hasFormulas: false });
    expect(plan[0].tasks[0].kind).toBe("review");
    expect(plan[0].tasks.length).toBeLessThan(4);
  });

  it("handles an exam tomorrow and a date in the past", () => {
    const plan = buildPlan(info("2026-12-02"), { today, duePerDay: [5], newCards: 10, topics, hasFormulas: true });
    expect(plan.map((d) => d.daysLeft)).toEqual([1, 0]);
    expect(buildPlan(info("2026-11-20"), { today, duePerDay: [], newCards: 0, topics: [], hasFormulas: false })).toEqual([]);
  });

  it("projects due cards per day and sizes mock papers", () => {
    const cards = [{ due: "2026-11-20T10:00:00Z" }, { due: "2026-12-01T18:00:00Z" }, { due: "2026-12-03T09:00:00Z" }, { due: "2027-02-01T00:00:00Z" }];
    expect(duePerDay(cards, today, 3)).toEqual([2, 0, 1, 0]);
    expect(mockQuestionCount(60)).toBe(4);
    expect(mockQuestionCount(180)).toBe(10);
    expect(mockQuestionCount(10)).toBe(2);
  });
});
