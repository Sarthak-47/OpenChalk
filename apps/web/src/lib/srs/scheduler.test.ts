import { describe, expect, it } from "vitest";
import { masteryOf, newCard, review } from "./scheduler";

const t0 = new Date("2026-01-01T10:00:00Z");

describe("FSRS scheduler", () => {
  it("a new card is unfamiliar", () => {
    expect(masteryOf(newCard(t0))).toBe("unfamiliar");
  });

  it("a first correct review moves it out of 'unfamiliar'", () => {
    const { card } = review(newCard(t0), "good", t0);
    expect(masteryOf(card)).not.toBe("unfamiliar");
    expect(card.due.getTime()).toBeGreaterThan(t0.getTime());
  });

  it("forgetting schedules the card sooner than remembering", () => {
    const start = newCard(t0);
    const again = review(start, "again", t0).card;
    const easy = review(start, "easy", t0).card;
    expect(again.due.getTime()).toBeLessThan(easy.due.getTime());
  });

  it("one review is never enough to count as mastered", () => {
    const { card } = review(newCard(t0), "easy", t0);
    expect(masteryOf(card)).not.toBe("mastered");
  });
});
