import { describe, expect, it } from "vitest";
import { buildPlan } from "./exam";
import { keepForPlan, studyMinutes, triage } from "./triage";

const t = (topic: string, share: number, cards = 0, weak = 0) => ({ topic, share, cards, weak });

describe("backlog triage", () => {
  it("clears what earns most per hour, skims what is left over, then skips", () => {
    const r = triage([t("Small", 0.05), t("Big", 0.5), t("Middle", 0.3), t("Tiny", 0.01)], 170);
    expect(r.rows.map((x) => [x.topic, x.verdict])).toEqual([["Big", "clear"], ["Middle", "clear"], ["Small", "skim"], ["Tiny", "skip"]]);
    expect(r.rows.reduce((a, x) => a + x.minutes, 0)).toBeLessThanOrEqual(170);
  });

  it("leaves out what is known, from the cards or because the student says so", () => {
    const topics = [t("Solid", 0.4, 10, 1), t("Said", 0.3), t("Rest", 0.3)];
    const r = triage(topics, 1000, ["said"]);
    expect(Object.fromEntries(r.rows.map((x) => [x.topic, x.verdict]))).toEqual({ Solid: "known", Said: "known", Rest: "clear" });
    expect(keepForPlan(topics, r).map((x) => x.topic)).toEqual(["Rest"]);
  });

  it("works without past papers, and never empties the plan", () => {
    const topics = [{ topic: "A", cards: 4, weak: 4 }, { topic: "General", cards: 9, weak: 9 }];
    const r = triage(topics, 0);
    expect(r).toMatchObject({ mapped: false, rows: [{ topic: "A", verdict: "skip", share: null }] });
    expect(keepForPlan([topics[0]], r)).toEqual([topics[0]]);
  });

  it("counts study time without the last day, mock days and reviews", () => {
    const plan = buildPlan({ date: "2026-12-08", minutesPerDay: 60, mockMinutes: 60 }, { today: new Date(2026, 11, 1), duePerDay: [24], newCards: 0, topics: [], hasFormulas: false });
    // Days 7, 6, 5, 4 and 2 before; 10 minutes of reviews today and a 30-minute debrief on day 2.
    expect(studyMinutes(plan, 60)).toBe(5 * 60 - 10 - 30);
  });
});
