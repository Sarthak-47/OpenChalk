import { describe, expect, it, vi } from "vitest";
import { addSource, createStudySet, getArtifact, openDb } from "./db";
import { addRecalls, generatePodcast, normalizeFormula, podcastToMarkdown, recallStretches, sameQuestion, workedOut, type Podcast, type PodcastLine } from "./podcast";
import { listeningFor, minutesLeft } from "./podcast-shared";

function fakeModel(...replies: unknown[]) {
  const queue = [...replies];
  return vi.spyOn(globalThis, "fetch").mockImplementation(async () =>
    new Response(JSON.stringify({ message: { content: JSON.stringify(queue.shift()) } }), { status: 200 }),
  );
}

const plan = { ideas: [{ idea: "Ohm's law", depth: "why" }, { idea: "Power", depth: "why" }], mistake: "Halving instead of doubling" };
const nothing = { lines: [{ host: "A", text: " " }, { host: "B", text: " " }, { host: "A", text: " " }, { host: "B", text: " " }] };

const part = (n: number) => ({
  lines: [
    { host: "A", text: `Welcome, part ${n}. Ohm's law says V equals I R [C1].`, formula: "V = IR", ref: "C1" },
    { host: "B", text: "So doubling R doubles the current?", ref: "C1" },
    { host: "A", text: "Careful: at fixed voltage, doubling R halves the current.", ref: "C1" },
    { host: "B", text: "Got it, current goes down.", ref: "C9" },
  ],
});

const recall = { question: "At fixed voltage, what does doubling R do to the current?", answer: "It halves it.", formula: "I equals V over R", topic: "Ohm's law", line: 3 };
const say = (host: "A" | "B", words: number): PodcastLine => ({ host, text: Array(words).fill("word").join(" "), citation: null });
const episode = (lines: PodcastLine[]): Podcast => ({ title: "T", minutes: 5, lines, generatedAt: "2026-12-23T00:00:00Z" });

describe("podcast", () => {
  it("writes the episode in parts sized to the length, with citations", async () => {
    const db = openDb(":memory:");
    const set = createStudySet(db, "Circuits", "Electrical");
    addSource(db, set.id, "pdf", "lec1.pdf", [{ locator: "p. 3", text: "Ohm's law states that V = IR for an ohmic conductor." }]);
    const spy = fakeModel(plan, part(1), nothing, part(2), nothing, { questions: [recall] });
    const p = await generatePodcast(db, { provider: "ollama", model: "m" }, set.id, { minutes: 5 });
    expect(spy).toHaveBeenCalledTimes(6); // a plan, 5 min ≈ 750 words ≈ 2 parts, each asked once for more, then one recall question for this short script
    expect(p.lines).toHaveLength(6); // two turns of the second part only repeat the first
    expect(p.lines[0].text).not.toContain("C1");
    expect(p.lines[0].citation?.source).toBe("lec1.pdf");
    expect(p.lines[3].citation).toBeNull(); // unknown passage label
    expect(getArtifact<Podcast>(db, set.id, "podcast")?.lines).toHaveLength(6);
    expect(podcastToMarkdown(p)).toContain("**Maya:** Welcome, part 1.");
    vi.restoreAllMocks();
  });

  it("takes the numbers of a worked example from the calculator", () => {
    const step = (finds: string, sum: string, unit: string) => ({ finds, sum, unit, why: "it is needed" });
    const steps = workedOut([step("the resistance", "4 kohm + 6 kohm", "kohm"), step("the power of a lamp", "3 W * 2", "W"), step("the current", "12 V / (10 kohm)", "mA")]);
    expect(steps?.map((s) => s.split(". Why")[0])).toEqual([expect.stringMatching(/= 10 k(?:Ω|ohm)$/), "the current: 12 V / (10 kohm) = 1.2 mA"]); // the lamp leads nowhere
    expect(workedOut([step("the current", "V / R", "A")])).toBeNull();
  });

  it("turns spoken formulas into LaTeX, or drops them", () => {
    expect(normalizeFormula("R_{load} equals R_{th}")).toBe("R_{load} = R_{th}");
    expect(normalizeFormula("P_{max} equals V_{th} squared over 4 R_{th}")).toBe("P_{max} = V_{th}^2 / 4 R_{th}");
    expect(normalizeFormula("$V = IR$")).toBe("V = IR");
    expect(normalizeFormula("R_load = R_th")).toBe("R_{load} = R_{th}");
    expect(normalizeFormula("\\frac{V_{th}}{R_{th}}")).toBe("\\frac{V_{th}}{R_{th}}");
    expect(normalizeFormula("the maximum power delivered")).toBeUndefined();
    expect(normalizeFormula("")).toBeUndefined();
  });

  it("asks a recall question about what was said, cited to the line that answers it", async () => {
    const db = openDb(":memory:");
    const set = createStudySet(db, "Circuits");
    addSource(db, set.id, "pdf", "lec1.pdf", [{ locator: "p. 3", text: "Ohm's law states that V = IR for an ohmic conductor." }]);
    fakeModel(plan, part(1), nothing, part(2), nothing, { questions: [recall] });
    const p = await generatePodcast(db, { provider: "ollama", model: "m" }, set.id, { minutes: 5 });
    expect(p.recalls).toHaveLength(1);
    expect(p.recalls![0]).toMatchObject({ after: 5, formula: "I = V / R", topic: "Ohm's law" });
    expect(p.recalls![0].citation?.source).toBe("lec1.pdf");
    expect(getArtifact<Podcast>(db, set.id, "podcast")?.recalls).toHaveLength(1);
    expect(podcastToMarkdown(p)).toContain("> **Recall:** At fixed voltage");
    vi.restoreAllMocks();
  });

  it("keeps the episode when the recall questions cannot be written", async () => {
    const db = openDb(":memory:");
    const set = createStudySet(db, "Circuits");
    vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response("down", { status: 500 }));
    const p = await addRecalls(db, { provider: "ollama", model: "m" }, set.id, episode([say("A", 20)]));
    expect(p.lines).toHaveLength(1);
    expect(p.recalls).toBeUndefined(); // so the player still offers to add them
    vi.restoreAllMocks();
  });

  it("does not ask the same thing twice, even if the model does", async () => {
    const db = openDb(":memory:");
    const set = createStudySet(db, "Circuits");
    const q1 = "What happens to the maximum power delivered if the load resistance is not equal to the Thevenin resistance?";
    const q2 = "What happens to the maximum power delivered when the load resistance does not match the Thévenin resistance?";
    expect(sameQuestion(q1, q2)).toBe(true);
    expect(sameQuestion(q1, "How do you find the Thevenin resistance of a network?")).toBe(false);
    const ep = episode(Array.from({ length: 18 }, () => say("A", 50))); // two stretches
    const cfg = { provider: "ollama", model: "m" } as const;
    fakeModel({ questions: [{ ...recall, question: q1 }] }, { questions: [{ ...recall, question: q2 }, recall] });
    expect((await addRecalls(db, cfg, set.id, ep)).recalls?.map((r) => r.question)).toEqual([q1, recall.question]);
    vi.restoreAllMocks();
    fakeModel({ questions: [{ ...recall, question: q1 }] }, { questions: [{ ...recall, question: q2 }] });
    expect((await addRecalls(db, cfg, set.id, ep)).recalls).toHaveLength(1);
    vi.restoreAllMocks();
  });

  it("rejects questions about the hosts, which make useless flashcards", async () => {
    const db = openDb(":memory:");
    const set = createStudySet(db, "Circuits");
    fakeModel({ questions: [{ ...recall, question: "What mistake did Dev make?" }, recall] });
    const p = await addRecalls(db, { provider: "ollama", model: "m" }, set.id, episode([say("A", 20)]));
    expect(p.recalls?.map((r) => r.question)).toEqual([recall.question]);
    vi.restoreAllMocks();
  });

  it("pauses about every three minutes, after Maya and never after a question of Dev's", () => {
    const lines = Array.from({ length: 30 }, (_, i) => say(i % 2 ? "B" : "A", 50)); // 1500 words, 10 minutes
    const cuts = recallStretches(lines).map((s) => s.to);
    expect(cuts).toHaveLength(3);
    expect(cuts.at(-1)).toBe(29);
    for (const c of cuts.slice(0, -1)) expect(lines[c].host).toBe("A");
    expect(recallStretches([say("A", 30)])).toEqual([{ from: 0, to: 0 }]);
  });

  it("resumes the same episode and starts a new one from the top", () => {
    const p = episode([say("A", 150), say("B", 150), say("A", 150)]);
    const saved = { episode: p.generatedAt, index: 2, finished: false, results: { 0: "got" as const } };
    expect(listeningFor(p, saved)).toBe(saved);
    expect(listeningFor({ ...p, generatedAt: "later" }, saved)).toMatchObject({ index: 0, results: {} });
    expect(listeningFor(p, null).index).toBe(0);
    expect(minutesLeft(p, 1)).toBe(2);
  });
});
