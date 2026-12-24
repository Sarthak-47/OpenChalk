import { afterEach, describe, expect, it, vi } from "vitest";
import { insertCards } from "./cards";
import { addSource, createStudySet, listSources, openDb, setSourcePaper } from "./db";
import { buildPlan } from "./exam";
import { gain, looksLikePaper, mapRows, OTHER, topicKey, weightTopics, type MappedPaper } from "./exam-map";
import { contextWindows } from "./generate";
import { examMapFor, findInPaper, generateExamMap, moveQuestion, printedMarks, splitMarks } from "./papers";

const q = (topic: string, marks: number | null) => ({ number: "1", text: topic, marks, locator: "p. 1", topic });
const paper = (id: string, ...questions: ReturnType<typeof q>[]): MappedPaper => ({ sourceId: id, name: id, questions });

function fakeModel(...replies: unknown[]) {
  const queue = [...replies];
  return vi.spyOn(globalThis, "fetch").mockImplementation(async () =>
    new Response(JSON.stringify({ message: { content: JSON.stringify(queue.shift()) } }), { status: 200 }),
  );
}
afterEach(() => vi.restoreAllMocks());

describe("exam map arithmetic", () => {
  it("matches topic names that differ in accents, plurals and filler words", () => {
    expect(topicKey("Thévenin's Theorem")).toBe(topicKey("thevenin theorem"));
    expect(topicKey("Kirchhoff’s Laws")).toBe(topicKey("Kirchhoff's law"));
    expect(topicKey("Mesh analysis")).not.toBe(topicKey("Nodal analysis"));
    expect(topicKey("Laws")).not.toBe("");
  });

  it("weighs papers equally and fills in marks that are not printed", () => {
    const rows = mapRows(
      [paper("2023", q("Thevenin", 10), q("Mesh", 30)), paper("2024", q("Thévenin's theorem", 5), q("Mesh", null))],
      [{ topic: "thevenin", cards: 4, weak: 1 }],
    );
    expect(rows.map((r) => r.topic)).toEqual(["Mesh", "Thevenin"]);
    expect(rows[0].share).toBeCloseTo((0.75 + 0.5) / 2);
    expect(rows[1]).toMatchObject({ papers: 2, cards: 4, weak: 1 });
    expect(rows.reduce((n, r) => n + r.share, 0)).toBeCloseTo(1);
    expect(gain(rows[0])).toBeCloseTo(0.625); // no cards: all of it still to gain
    expect(gain(rows[1])).toBeCloseTo(0.375 / 4);
  });

  it("recognises question papers without catching notes", () => {
    expect(looksLikePaper("NT end-sem 2024.pdf", "")).toBe(true);
    expect(looksLikePaper("scan.pdf", "B.Tech III Semester Examination 2023\nTime: 3 hours   Max. Marks: 70")).toBe(true);
    expect(looksLikePaper("Lecture 4.pdf", "Today we answer all the questions from last time about Thevenin.")).toBe(false);
  });

  it("only trusts marks the paper prints", () => {
    expect(printedMarks("State KCL. [5]", 5)).toBe(5);
    expect(printedMarks("Explain both. (7+7)", 14)).toBe(14);
    expect(printedMarks("State KCL. [15]", 5)).toBeNull();
    expect(printedMarks("A 2.5 V source", 5)).toBeNull();
    expect(printedMarks("anything", null)).toBeNull();
    expect(splitMarks("Q6. Write short notes on: series and\n parallel resonance. [5+5]\nQ7. Next (3+4)", "Write short notes on: series and parallel resonance.")).toBe(10);
    expect(splitMarks("State KCL and KVL. [5] Then (3+4)", "State KCL and KVL.")).toBeNull();
  });

  it("puts topics with marks to gain first in the daily plan", () => {
    const stats = [{ topic: "Power", cards: 5, weak: 5 }, { topic: "Thevenin", cards: 5, weak: 3 }];
    const rows = mapRows([paper("a", q("Thevenin", 30), q("Mesh analysis", 60), q(OTHER, 10))], stats);
    const topics = weightTopics(stats, rows);
    expect(topics.map((t) => t.topic)).toEqual(["Power", "Thevenin", "Mesh analysis"]);
    const plan = buildPlan({ date: "2026-12-12", minutesPerDay: 90, mockMinutes: 60 }, { today: new Date(2026, 11, 1), duePerDay: [], newCards: 0, topics, hasFormulas: false });
    const focus = plan.flatMap((d) => d.tasks).filter((t) => t.kind === "quiz" && t.topic).map((t) => t.topic);
    expect(focus[0]).toBe("Mesh analysis");
    expect(focus).toContain("Power");
    expect(weightTopics(stats, [])).toBe(stats);
  });
});

it("lists a topic once, however many flashcard topics belong to it", () => {
  const rows = mapRows([{ sourceId: "a", name: "2024", questions: [{ number: "1", text: "q", marks: 10, locator: "p. 1", topic: "Critical radius of insulation" }] }], []);
  const stats = [{ topic: "Critical Radius", cards: 2, weak: 1 }, { topic: "Critical radius of a cylinder", cards: 3, weak: 3 }, { topic: "Fins", cards: 1, weak: 0 }];
  const placed = Object.fromEntries(stats.slice(0, 2).map((t) => [topicKey(t.topic), "Critical radius of insulation"]));
  expect(weightTopics(stats, rows, placed)).toEqual([{ topic: "Critical radius of insulation", cards: 5, weak: 4, share: 1 }, { topic: "Fins", cards: 1, weak: 0, share: 0 }]);
});

describe("reading past papers", () => {
  const text = "End Semester Examination 2024. Max marks: 20\n1. State and prove Thevenin's theorem for a linear network. [12]\n2. Find the mesh currents in the circuit shown. [8]";
  const cfg = { provider: "ollama", model: "m" } as const;
  const read = {
    questions: [
      { number: "1", text: "State and prove Thevenin's theorem for a linear network.", marks: 12 },
      { number: "2", text: "Find the mesh currents in the circuit shown.", marks: 9 },
      { number: "3", text: "Explain the superposition principle with an example.", marks: 5 },
    ],
  };

  it("drops invented questions, counts cards towards their topic and reads each paper once", async () => {
    const db = openDb(":memory:");
    const set = createStudySet(db, "Circuits");
    addSource(db, set.id, "text", "Notes", [{ locator: "p. 1", text: "Thevenin replaces a network by one source and one resistor." }]);
    addSource(db, set.id, "pdf", "scan.pdf", [{ locator: "p. 1", text }]);
    insertCards(db, set.id, [{ kind: "basic", front: "f", back: "b", tag: "Thevenin's Theorem", status: "active" }]);
    expect(listSources(db, set.id).map((s) => s.is_paper)).toEqual([0, 1]);
    expect(examMapFor(db, set.id).unread).toEqual(["scan.pdf"]);

    const sorted = { topics: ["Thevenin and Norton", "Mesh analysis"], items: [{ item: 1, topic: "Thevenin and Norton" }, { item: 2, topic: "Mesh analysis" }, { item: 9, topic: "Mesh analysis" }] };
    const placed = { items: [{ item: 1, topic: "Thevenin and Norton" }, { item: 5, topic: "Mesh analysis" }] };
    const spy = fakeModel(read, sorted, placed, sorted, placed);
    await generateExamMap(db, cfg, set.id);
    const { rows, unread } = examMapFor(db, set.id);
    expect(unread).toEqual([]);
    expect(rows.map((r) => r.topic)).toEqual(["Thevenin and Norton", "Mesh analysis"]);
    expect(rows[0]).toMatchObject({ cards: 1, weak: 1 });
    expect(rows[1].questions[0].marks).toBeNull(); // the model said 9, the paper says 8
    await generateExamMap(db, cfg, set.id);
    expect(spy).toHaveBeenCalledTimes(5); // read, sort and place cards, then only sort and place

    // A question the student moves stays put when topics are sorted again.
    const paperId = listSources(db, set.id)[1].id;
    expect(moveQuestion(db, set.id, { sourceId: paperId, index: 1, topic: "Nodal analysis" })).toBe(true);
    expect(moveQuestion(db, set.id, { sourceId: paperId, index: 7, topic: "Nodal analysis" })).toBe(false);
    fakeModel(sorted, placed);
    await generateExamMap(db, cfg, set.id);
    expect(examMapFor(db, set.id).rows.map((r) => r.topic)).toContain("Nodal analysis");

    // Papers do not leak into notes and cards, and an unmarked one leaves the map.
    expect(contextWindows(db, set.id).flatMap((c) => c.chunks).map((c) => c.source_name)).toEqual(["Notes"]);
    setSourcePaper(db, listSources(db, set.id)[1].id, false);
    expect(examMapFor(db, set.id).rows).toEqual([]);
  });

  it("finds a question that runs over two passages", () => {
    const chunk = (id: string, t: string) => ({ id, source_id: "s", locator: id, text: t });
    const chunks = [chunk("a", "Unrelated heading"), chunk("b", "Derive the condition for maximum"), chunk("c", "power transfer to a resistive load.")];
    expect(findInPaper(chunks, "Derive the condition for maximum power transfer to a resistive load.")?.id).toBe("b");
    expect(findInPaper(chunks, "What is a transformer used for in practice?")).toBeNull();
  });
});
