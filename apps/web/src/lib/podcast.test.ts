import { describe, expect, it, vi } from "vitest";
import { addSource, createStudySet, getArtifact, openDb } from "./db";
import { generatePodcast, normalizeFormula, podcastToMarkdown, type Podcast } from "./podcast";

function fakeModel(...replies: unknown[]) {
  const queue = [...replies];
  return vi.spyOn(globalThis, "fetch").mockImplementation(async () =>
    new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(queue.shift()) } }] }), { status: 200 }),
  );
}

const part = (n: number) => ({
  lines: [
    { host: "A", text: `Welcome, part ${n}. Ohm's law says V equals I R [C1].`, formula: "V = IR", ref: "C1" },
    { host: "B", text: "So doubling R doubles the current?", ref: "C1" },
    { host: "A", text: "Careful: at fixed voltage, doubling R halves the current.", ref: "C1" },
    { host: "B", text: "Got it, current goes down.", ref: "C9" },
  ],
});

describe("podcast", () => {
  it("writes the episode in parts sized to the length, with citations", async () => {
    const db = openDb(":memory:");
    const set = createStudySet(db, "Circuits", "Electrical");
    addSource(db, set.id, "pdf", "lec1.pdf", [{ locator: "p. 3", text: "Ohm's law states that V = IR for an ohmic conductor." }]);
    const spy = fakeModel(part(1), part(2));
    const p = await generatePodcast(db, { provider: "ollama", model: "m" }, set.id, { minutes: 5 });
    expect(spy).toHaveBeenCalledTimes(2); // 5 min ≈ 750 words ≈ 2 parts
    expect(p.lines).toHaveLength(8);
    expect(p.lines[0].text).not.toContain("C1");
    expect(p.lines[0].citation?.source).toBe("lec1.pdf");
    expect(p.lines[3].citation).toBeNull(); // unknown passage label
    expect(getArtifact<Podcast>(db, set.id, "podcast")?.lines).toHaveLength(8);
    expect(podcastToMarkdown(p)).toContain("**Maya:** Welcome, part 1.");
    vi.restoreAllMocks();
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
});
