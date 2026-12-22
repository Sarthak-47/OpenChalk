import { afterEach, describe, expect, it, vi } from "vitest";
import { listCards } from "./cards";
import { addSource, addTutorMessage, createStudySet, openDb } from "./db";
import { generateMindMap, mergeBranches } from "./mindmap";
import { layoutMindMap, MAP_W } from "./mindmap-shared";
import { devMessages, reportTeach, startTeach, toYou } from "./tutor/teach";

const cfg = { provider: "ollama", model: "m" } as const;
const reply = (...replies: unknown[]) => {
  const queue = [...replies];
  return vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(queue.shift()) } }] }), { status: 200 }));
};
afterEach(() => vi.restoreAllMocks());

function setUp() {
  const db = openDb(":memory:");
  const set = createStudySet(db, "Circuits");
  addSource(db, set.id, "text", "Notes", [{ locator: "p. 1", text: "Ohm's law: the current through a conductor is proportional to the voltage across it." }]);
  return { db, id: set.id };
}
const leaf = (label: string) => ({ label, detail: "d", citation: null });

describe("mind map", () => {
  it("joins the same topic from two parts and drops repeated ideas", () => {
    const m = mergeBranches([
      { label: "Kirchhoff's laws", children: [leaf("KCL"), leaf("KVL")] },
      { label: "Kirchhoff law", children: [leaf("KVL"), leaf("Loop equations for a very long chain of connected meshes")] },
      { label: "Empty", children: [] },
    ]);
    expect(m).toHaveLength(1);
    expect(m[0].children.map((c) => c.label)).toEqual(["KCL", "KVL", "Loop equations for a very long chain of…"]);
  });

  it("keeps every node on the canvas and off its neighbours", () => {
    const branches = [6, 1, 4, 5, 2].map((n, b) => ({ label: `B${b}`, children: Array.from({ length: n }, (_, i) => leaf(`${b}.${i}`)) }));
    const { nodes, links, h } = layoutMindMap({ generatedAt: "", branches });
    expect(nodes).toHaveLength(5 + 18);
    expect(links).toHaveLength(nodes.length);
    for (const n of nodes) {
      expect(n.x).toBeGreaterThanOrEqual(0);
      expect(n.x + n.w).toBeLessThanOrEqual(MAP_W);
      expect(n.y - 27).toBeGreaterThanOrEqual(0);
      expect(n.y + 27).toBeLessThanOrEqual(h);
      for (const o of nodes) if (o !== n && o.side === n.side && o.kind === n.kind) expect(Math.abs(o.y - n.y)).toBeGreaterThanOrEqual(54);
    }
  });

  it("cites each idea", async () => {
    const { db, id } = setUp();
    reply({ branches: [{ label: "Ohm's law", children: [{ label: "V = IR", detail: "Proportional.", ref: "C1", quote: "proportional to the voltage across it" }] }] });
    const m = await generateMindMap(db, cfg, id);
    expect(m.branches[0].children[0].citation).toMatchObject({ source: "Notes", verified: true });
  });
});

describe("teach-back", () => {
  it("keeps Dev from teaching and hides passage labels", () => {
    const m = devMessages("Ohm's law", "[C1] (Notes, p. 1)\nfacts", [], "Current is voltage over resistance.");
    expect(m[0].content).toContain("[From: Notes, p. 1]");
    expect(m.at(-1)!.content).toContain("Do not explain");
  });

  it("talks to the student, not about them", () => {
    expect(toYou("The student's idea is right, but the student was vague. They failed to name units.")).toBe("Your idea is right, but you were vague. You failed to name units.");
  });

  it("turns gaps into flashcards, not what was clear", async () => {
    const { db, id } = setUp();
    const s = startTeach(db, id, "Ohm's law");
    await expect(reportTeach(db, cfg, id)).rejects.toThrow("Explain something first");
    addTutorMessage(db, id, s.thread, "user", "V is I times R.");
    const p = (status: string, front: string) => ({ point: front, status, note: "n", front, back: "b", ref: "C1", quote: "current through a conductor" });
    reply({ points: [p("clear", "State it"), p("missing", "When does it hold?")], next: "Say when it holds." });
    const r = await reportTeach(db, cfg, id);
    expect(r.cardsAdded).toBe(1);
    expect(listCards(db, id, "active").map((c) => [c.front, c.tag])).toEqual([["When does it hold?", "Ohm's law"]]);
  });
});
