import { afterEach, describe, expect, it, vi } from "vitest";
import { usableArtifact } from "./backup";
import { listCards } from "./cards";
import { addSource, createStudySet, getArtifact, openDb } from "./db";
import { againViva, answerViva, credit, endViva, passes, startViva, viewOf, type Viva } from "./viva";
import { markOf, tally } from "./viva-shared";

const cfg = { provider: "ollama", model: "m" } as const;
/** Each call to the model gets the next reply. Returns what was sent. */
function reply(...replies: unknown[]) {
  const queue = [...replies], sent: string[] = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (_, init) => {
    sent.push(String(init?.body));
    return new Response(JSON.stringify({ message: { content: JSON.stringify(queue.shift()) } }), { status: 200 });
  });
  return sent;
}
afterEach(() => vi.restoreAllMocks());

const TEXT = "A starter is needed because at standstill the back EMF is zero, so only the small armature resistance limits the current.";
const Q = (question: string, points = ["Back EMF is zero at standstill", "Only the armature resistance limits the current"]) => ({
  question, points, model: "At standstill there is no back EMF, so the current would be very large.", easier: "Why not just switch it on?", ref: "C1", quote: "at standstill the back EMF is zero",
});
const heard = (said: string[], words: string[], more = {}) => ({ points: said.map((s, i) => ({ n: i + 1, said: s, words: words[i] ?? "" })), wrong: "", follow: "What limits the current then?", ...more });

async function begun(...questions: ReturnType<typeof Q>[]) {
  const db = openDb(":memory:");
  const { id } = createStudySet(db, "Machines");
  addSource(db, id, "text", "Notes", [{ locator: "p. 1", text: TEXT }]);
  reply({ questions });
  const v = await startViva(db, cfg, id, { topic: "", count: questions.length });
  vi.restoreAllMocks();
  return { db, id, v };
}

describe("viva", () => {
  it("leaves out questions about the notes and repeats, and keeps the points to itself until the end", async () => {
    const { v } = await begun(Q("Why does a DC motor need a starter?"), Q("According to the text, what is zero?"), Q("Why does a DC motor need a starter"), Q("What is back EMF?"));
    expect(v.questions.map((q) => q.question)).toEqual(["Why does a DC motor need a starter?", "What is back EMF?"]);
    expect(v.questions[0].citation?.quote).toContain("back EMF is zero");
    const seen = JSON.stringify(viewOf(v));
    expect(seen).not.toContain("armature");
    expect(seen).not.toContain("very large");
    expect(seen).not.toContain("What is back EMF?");
  });

  it("prefers questions that ask one thing", async () => {
    const db = openDb(":memory:");
    const { id } = createStudySet(db, "Machines");
    addSource(db, id, "text", "Notes", [{ locator: "p. 1", text: TEXT }]);
    reply({ questions: [Q("What is a starter and why is it used?"), Q("What is back EMF?")] });
    expect((await startViva(db, cfg, id, { topic: "", count: 1 })).questions.map((q) => q.question)).toEqual(["What is back EMF?"]);
  });

  it("follows up once on a thin answer, then moves on, and judges both answers together", async () => {
    const { db, id } = await begun(Q("Why does a motor need a starter?"), Q("What is back EMF?"));
    let sent = reply(heard(["full", "no"], ["back emf is zero"]));
    let v = await answerViva(db, cfg, id, 1, "Um the back EMF is zero");
    expect(viewOf(v)).toMatchObject({ at: 0, turn: 2, probing: true, talk: [{ answer: "Um the back EMF is zero" }, { ask: "What limits the current then?" }] });
    vi.restoreAllMocks();
    sent = reply(heard(["full", "no"], ["back emf is zero"]));
    v = await answerViva(db, cfg, id, 2, "I am guessing the wires");
    expect(sent[0]).toContain("Um the back EMF is zero");
    expect(viewOf(v)).toMatchObject({ at: 1, turn: 3, probing: false });
  });

  it("does nothing when an answer is sent twice", async () => {
    const { db, id } = await begun(Q("Why a starter?"), Q("What is back EMF?"));
    const sent = reply(heard(["full", "full"], ["back emf is zero", "only the armature resistance"]));
    await answerViva(db, cfg, id, 1, "Back EMF is zero so only the armature resistance is left");
    const v = await answerViva(db, cfg, id, 1, "Back EMF is zero so only the armature resistance is left");
    expect(sent).toHaveLength(1);
    expect(v.at).toBe(1);
  });

  it("moves on without asking the model when the student does not know", async () => {
    const { db, id } = await begun(Q("Why a starter?"));
    const sent = reply();
    const v = await answerViva(db, cfg, id, 1, "Sorry, I don't know.");
    expect(sent).toHaveLength(0);
    expect(viewOf(v).results?.[0]).toMatchObject({ points: [{ said: "no" }, { said: "no" }], exchanges: [{ answer: "" }] });
    for (const s of ["", "I don't remember this one", "um, no idea sir", "pass", "not sure"]) expect(passes(s), s).toBe(true);
    for (const s of ["I don't know why, but the current is large", "no idea of the unit but it is torque", "Pass transistors"]) expect(passes(s), s).toBe(false);
  });

  it("turns weak answers into cards and asks only those again", async () => {
    const { db, id } = await begun(Q("Why a starter?"), Q("What is back EMF?"));
    reply(heard(["full", "full"], ["back emf is zero", "only the armature resistance"]));
    await answerViva(db, cfg, id, 1, "Back EMF is zero so only the armature resistance is left");
    const v = await answerViva(db, cfg, id, 2, "");
    expect(v.cardsAdded).toBe(1);
    expect(listCards(db, id, "active").map((c) => c.front)).toEqual(["What is back EMF?"]);
    expect(db.prepare("SELECT activity, correct, score FROM attempts ORDER BY id").all().map((r) => ({ ...r }))).toEqual([{ activity: "viva", correct: 1, score: 1 }, { activity: "viva", correct: 0, score: 0 }]);
    const again = againViva(db, id);
    expect(viewOf(again)).toMatchObject({ at: 0, total: 1, talk: [{ ask: "What is back EMF?" }] });
    expect(again.questions[0].said).toBeUndefined();
  });

  it("can stop early, counting only what was answered", async () => {
    const { db, id } = await begun(Q("Why a starter?"), Q("What is back EMF?"));
    expect(() => endViva(db, id)).toThrow("Answer a question first");
    reply(heard(["full", "no"], ["back emf is zero"]));
    await answerViva(db, cfg, id, 1, "the back EMF is zero");
    const v = viewOf(endViva(db, id));
    expect(v.results).toHaveLength(1);
    expect(v.results![0].exchanges).toEqual([{ ask: "Why a starter?", answer: "the back EMF is zero" }]);
    expect(usableArtifact("viva", JSON.stringify(getArtifact<Viva>(db, id, "viva")))).toBe(true);
  });

  it("gives credit only for words the student said", () => {
    const points = ["a", "b", "c"];
    expect(credit([{ n: 1, said: "full", words: "the flux falls" }, { n: 2, said: "full", words: "the speed rises dangerously" }, { n: 3, said: "partly", words: "" }], points, "Um the flux, it falls")).toEqual(["full", "no", "no"]);
    expect(markOf({ points: [{ point: "a", said: "full" }], wrong: "You said it stops." })).toBe(0.75);
    expect(tally([{ question: "", exchanges: [], model: "", citation: null, wrong: "", points: [{ point: "a", said: "full" }, { point: "b", said: "partly" }] }])).toEqual({ got: 1.5, of: 2 });
  });
});
