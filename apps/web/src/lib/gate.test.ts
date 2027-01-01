import { beforeEach, describe, expect, it, vi } from "vitest";
import { listCards } from "./cards";
import { addSource, createStudySet, openDb } from "./db";
import { alike, generateGate, handIn, inUnit, range, sitAgain } from "./gate";
import { markOne, minutesFor, readNumber, tactics, totals, type Answers, type GateQuestion } from "./gate-shared";
import { mistakesOf } from "./mistakes";

const replies: unknown[] = [];
const asked: string[] = [];
vi.mock("./llm/providers", async (orig) => ({
  ...(await orig<object>()),
  chatJson: async (_: unknown, messages: { content: string }[], schema: { parse: (x: unknown) => unknown }) => {
    asked.push(messages.map((m) => m.content).join("\n"));
    const next = replies.shift();
    if (next instanceof Error) throw next;
    if (next === undefined) throw new Error("no reply left");
    return schema.parse(next);
  },
}));
// Without the engine, sums are worked out by the app itself.
vi.mock("./math/engine", () => ({ compute: async () => null }));
beforeEach(() => void (replies.length = asked.length = 0));

const cite = { ref: "C1", quote: "the current is proportional to the voltage" };
const one = (question: string, more = {}) => ({ type: "one", question, options: ["6 V", "2 V", "3 V", "4 V"], explanations: ["Correct, it halves.", "Wrong.", "Wrong.", "Wrong."], answer: 0, marks: 1, ...cite, ...more });
const many = (question: string, more = {}) => ({ type: "many", question, options: ["V = IR", "I = VR", "P = VI", "P = V/I"], explanations: ["True. It is the law.", "False. Divided.", "True. Power.", "False. A product."], answers: [0, 2], marks: 2, ...cite, ...more });
const number = (question: string, more = {}) => ({ type: "number", question, unit: "mA", working: "$I = V/R$", compute: "12 / (2000 + 4000)", value: 2, marks: 2, ...cite, ...more });
const second = (...a: object[]) => ({ answers: a.map((x, i) => ({ question: i + 1, working: "", right: [], ...x })) });

function library() {
  const db = openDb(":memory:");
  const { id } = createStudySet(db, "Circuits");
  addSource(db, id, "text", "Notes", [{ locator: "p1", text: "Ohm's law: the current is proportional to the voltage. ".repeat(4) }]);
  return { db, id };
}
const cfg = {} as never;

const base = { id: "a", question: "?", citation: null };
const single: GateQuestion = { ...base, type: "one", marks: 2, options: ["a", "b", "c", "d"], answers: [1], explanations: ["", "", "", ""] };
const multi: GateQuestion = { ...single, id: "b", type: "many", answers: [0, 2] };
const num: GateQuestion = { ...base, id: "c", type: "number", marks: 1, unit: "V", answer: 2.5, low: 2.475, high: 2.525, decimals: 2, working: "" };

describe("marking a GATE-style paper", () => {
  it("takes a third off only where there is one right option", () => {
    expect(markOne(single, { picked: [1] })).toEqual({ outcome: "right", got: 2 });
    expect(markOne(single, { picked: [0] }).got).toBeCloseTo(-2 / 3);
    expect(markOne(single, { picked: [] })).toEqual({ outcome: "blank", got: 0 });
    expect(markOne(multi, { picked: [2, 0] }).got).toBe(2);
    for (const picked of [[0], [0, 1, 2], [1]]) expect(markOne(multi, { picked })).toEqual({ outcome: "wrong", got: 0 });
  });

  it("reads numbers as people type them", () => {
    expect(["2.5", " 2.50 ", "−3", "1,200", "2e-3", ".5", "+4"].map(readNumber)).toEqual([2.5, 2.5, -3, 1200, 0.002, 0.5, 4]);
    expect(["", "2.5 V", "1,2", "abc", "-", undefined].map(readNumber)).toEqual([null, null, null, null, null, null]);
    expect([markOne(num, { typed: "2.51" }).got, markOne(num, { typed: "2.6" }), markOne(num, { typed: "two" }).outcome]).toEqual([1, { outcome: "wrong", got: 0 }, "blank"]);
  });

  it("adds up, and says what the guesses did", () => {
    const qs = [1, 2, 3].map((n) => ({ ...single, id: `o${n}` })).concat([multi as never, num as never]);
    const answers: Answers = { o1: { picked: [1] }, o2: { picked: [0], unsure: true }, o3: { picked: [3], unsure: true } };
    const t = totals(qs, answers);
    expect(t).toMatchObject({ score: 0.67, of: 9, gained: 2, lost: 1.33, right: 1, wrong: 2, blank: 2, freeBlanks: 2, guesses: { n: 2, right: 0, net: -1.33 } });
    expect(tactics(t).map((s) => s.slice(0, 22))).toEqual(["You left 2 questions e", "The 2 answers you were"]);
    expect(tactics(totals([single], { a: { picked: [1] } }))).toEqual([]);
  });

  it("keeps the real paper's pace", () => expect([10, 20, 65].map(minutesFor)).toEqual([30, 55, 180]));
});

describe("number answers", () => {
  it("are in the unit asked for, whichever way the sum was written", () => {
    expect(inUnit(0.002, "mA", 2)).toBeCloseTo(2);
    expect(inUnit(2, "mA", 2)).toBe(2);
    expect(inUnit(0.25, "%", 25)).toBeCloseTo(25);
    expect(inUnit(7, "comparisons", 7)).toBe(7);
  });
  it("are exact when whole, and have room for rounding when not", () => {
    expect(range(7)).toEqual({ answer: 7, low: 7, high: 7, decimals: 0 });
    expect(range(2 / 3)).toMatchObject({ answer: 0.67, decimals: 2 });
    const r = range(2 / 3)!;
    expect(r.low < 0.667 && r.high > 0.67 && r.high < 0.68).toBe(true);
    const small = range(-0.0123)!;
    expect(small.low < -0.0123 && small.high > -0.0123).toBe(true);
    expect([range(1e-5), range(3e9), range(NaN)]).toEqual([null, null, null]);
  });
});

describe("setting the paper", () => {
  it("keeps only what comes out the same a second time", async () => {
    const { db, id } = library();
    replies.push(
      { questions: [
        one("What is the voltage across half of a divider at 12 V?"),
        many("About resistors, which of these are true?"),
        many("Regarding power dissipated, which hold for every load?", { answers: [0] }),
        number("A 12 V source drives 2 kΩ and 4 kΩ in series. Find the current in mA."),
        number("Two 3 kΩ lamps share a 9 V battery in parallel. What total current flows, in mA?", { compute: "9 / 3000", value: 3 }),
      ] },
      second({ right: ["A"] }),
      second({ right: ["A", "C"] }, { compute: "12 / 6000", value: 2 }, { compute: "9 / 1500", value: 6 }),
      { questions: [] }, { questions: [] }, { questions: [] },
    );
    const warnings: string[] = [];
    const v = await generateGate(db, cfg, id, 4, (m, k) => void (k && warnings.push(m)));
    expect(v.questions.map((q) => [q.type, q.marks])).toEqual([["one", 1], ["many", 2], ["number", 2]]);
    expect(warnings).toEqual(["3 questions passed the answer check, not 4. The time is set to match."]);
    // The page must not know the key before the end.
    expect(JSON.stringify(v)).not.toMatch(/answers?"|explan|working|"low"/);
    expect(asked.at(-1)).toContain("Already on the paper");
  });

  it("fails when nothing could be trusted, and passes on a dead connection", async () => {
    const { db, id } = library();
    replies.push({ questions: [] }, { questions: [] }, { questions: [] });
    await expect(generateGate(db, cfg, id, 4)).rejects.toThrow(/passed the answer check/);
    replies.push(new Error("Could not reach Ollama."));
    await expect(generateGate(db, cfg, id, 4)).rejects.toThrow(/reach Ollama/);
  });

  it("knows a question it has already asked", () => {
    expect(alike("Find the current in a 2 kΩ resistor at 12 V.", "Find the current in a 2 kΩ resistor at 12 V?")).toBe(true);
    expect(alike("Consider a plane wall with uniform internal heat generation and constant thermal conductivity. Which of the following statements are true?", "Regarding a plane wall with uniform internal heat generation and constant thermal conductivity, which of these statements are true?")).toBe(true);
    expect(alike("Which of these statements about diodes are true?", "Which of these statements about transistors are true?")).toBe(false);
    expect(alike("State Kirchhoff's current law in words.", "Find the current in a 2 kΩ resistor at 12 V.")).toBe(false);
  });
});

describe("handing in", () => {
  async function sat() {
    const { db, id } = library();
    replies.push({ questions: [one("What is the voltage across half of a divider?"), many("About resistors, which are true?"), number("Find the current in mA for 12 V over 6 kΩ.")] }, second({ right: ["A"] }), second({ right: ["A", "C"] }, { compute: "12 / 6000", value: 2 }));
    const v = await generateGate(db, cfg, id, 3);
    return { db, id, v };
  }

  it("marks it once, keeps the mistakes, and leaves out what was empty", async () => {
    const { db, id, v } = await sat();
    const [a, , c] = v.questions;
    const wrong = a.options!.indexOf("2 V");
    const sent = { generatedAt: v.generatedAt, seconds: 99999, answers: { [a.id]: { picked: [wrong] }, [c.id]: { typed: "2" }, stranger: { typed: "1" } } };
    const r = handIn(db, id, sent);
    expect(Object.keys(r.done!.answers)).toHaveLength(2);
    expect(r.done!.seconds).toBe(v.minutes * 60);
    expect(totals(r.done!.questions, r.done!.answers)).toMatchObject({ right: 1, wrong: 1, blank: 1, score: 1.67 });
    const m = mistakesOf(db, id);
    expect(m).toHaveLength(1);
    expect(m[0]).toMatchObject({ activity: "gate", hasCard: true, given: `(${"ABCD"[wrong]}) 2 V` });
    expect(m[0].expected).toContain("6 V");
    // A second hand-in changes nothing.
    expect(handIn(db, id, { ...sent, answers: {} })).toEqual(r);
    expect(listCards(db, id)).toHaveLength(1);
    const fresh = sitAgain(db, id, v.generatedAt);
    expect(fresh.done).toBeUndefined();
    expect(() => handIn(db, id, sent)).toThrow(/replaced/);
  });
});
