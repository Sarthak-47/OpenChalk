import { describe, expect, it, vi } from "vitest";
import { listCards } from "./cards";
import { addSource, createStudySet, getArtifact, openDb } from "./db";
import { balance, blankCorrect, generateCards, generateNotes, gradeAnswer } from "./generate";

/** A fake OpenAI-compatible model that returns canned JSON in order. */
function fakeModel(...replies: unknown[]) {
  const queue = [...replies];
  return vi.spyOn(globalThis, "fetch").mockImplementation(async () =>
    new Response(JSON.stringify({ message: { content: JSON.stringify(queue.shift()) } }), { status: 200 }),
  );
}

const cfg = { provider: "ollama" as const, model: "test" };

function seeded() {
  const db = openDb(":memory:");
  const set = createStudySet(db, "Circuits", "Electrical");
  addSource(db, set.id, "pdf", "lec1.pdf", [{ locator: "p. 3", text: "Ohm's law states that V = IR for an ohmic conductor at constant temperature." }]);
  return { db, set };
}

describe("generation", () => {
  it("writes notes and verifies quotes against the source", async () => {
    const { db, set } = seeded();
    fakeModel({
      sections: [
        {
          heading: "Ohm's law",
          points: [
            { text: "$V = IR$", ref: "C1", quote: "V = IR for an ohmic conductor" },
            { text: "Made up", ref: "C1", quote: "resistance doubles every Tuesday" },
          ],
        },
      ],
    });
    const notes = await generateNotes(db, cfg, set.id);
    const [good, bad] = notes.sections[0].points;
    expect(good.citation).toMatchObject({ locator: "p. 3", verified: true });
    expect(bad.citation?.verified).toBe(false);
    expect(getArtifact(db, set.id, "notes")).toBeTruthy();
    vi.restoreAllMocks();
  });

  it("stores generated cards as suggestions, without duplicates", async () => {
    const { db, set } = seeded();
    const card = { kind: "basic", front: "State Ohm's law", back: "$V=IR$", tag: "ohm", yield: "high", ref: "C1", quote: "V = IR" };
    fakeModel({ cards: [card] }, { cards: [card] });
    await generateCards(db, cfg, set.id);
    await generateCards(db, cfg, set.id);
    const cards = listCards(db, set.id);
    expect(cards).toHaveLength(1);
    expect(cards[0].status).toBe("suggested");
    vi.restoreAllMocks();
  });

  it("makes a marking scheme add up to the marks of the question", () => {
    const sum = (s: { marks: number }[]) => s.reduce((a, x) => a + x.marks, 0);
    expect(balance([{ point: "a", marks: 1 }, { point: "b", marks: 1 }], 2).map((x) => x.marks)).toEqual([1, 1]);
    expect(sum(balance([{ point: "a", marks: 3 }, { point: "b", marks: 5 }, { point: "c", marks: 1 }], 5))).toBe(5);
    expect(sum(balance([{ point: "a", marks: 0 }, { point: "b", marks: 0 }, { point: "c", marks: 0 }], 10))).toBe(10);
  });

  it("caps awarded marks at the scheme", async () => {
    fakeModel({ awarded: [{ point: 1, marks: 5, comment: "ok" }, { point: 1, marks: 2, comment: "again" }, { point: 9, marks: 2, comment: "ok" }], missing: [], feedback: "Good." });
    const g = await gradeAnswer(cfg, { id: "q", question: "State Ohm's law", marks: 2, scheme: [{ point: "States V = IR", marks: 2 }], citation: null }, "V = IR");
    expect(g.score).toBe(2);
    vi.restoreAllMocks();
  });

  it("grades with the grading model when one is set", async () => {
    const spy = fakeModel({ awarded: [{ point: 1, marks: 2, comment: "ok" }], missing: [], feedback: "Good." });
    await gradeAnswer({ ...cfg, gradingModel: "grader" }, { id: "q", question: "State Ohm's law", marks: 2, scheme: [{ point: "States V = IR", marks: 2 }], citation: null }, "V = IR");
    const sent = JSON.parse(String((spy.mock.calls[0][1] as RequestInit).body));
    expect(sent.model).toBe("grader");
    vi.restoreAllMocks();
  });

  it("checks fill-in-the-blank answers leniently", () => {
    expect(blankCorrect(" Kirchhoff's ", "kirchhoffs")).toBe(true);
    expect(blankCorrect("3.0", "3", ["3.0"])).toBe(true);
    expect(blankCorrect("", "x")).toBe(false);
  });
});
