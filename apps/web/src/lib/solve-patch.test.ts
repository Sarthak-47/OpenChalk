import { afterEach, expect, it, vi } from "vitest";
import { patched, solveProblem, wantsSeveral } from "./solve";

const raw = {
  problem: "Find 2 + 3.", givens: [], find: "the sum", concept: "Addition",
  steps: [{ title: "Add", explain: "Add the two.", compute: "s = 2 +* 3" }],
  final: { names: ["s"], compute: "s", check: "3 + 2" },
};

it("puts corrected lines into the solution and leaves the rest", () => {
  const p = patched(raw, { steps: [{ step: 1, compute: "s = 2 + 3" }, { step: 2, title: "Double", compute: "d = 2*s" }], final: { compute: "d", check: "" } })!;
  expect(p.steps).toEqual([{ title: "Add", explain: "Add the two.", compute: "s = 2 + 3" }, { title: "Double", explain: "", compute: "d = 2*s" }]);
  expect(p.final).toEqual({ names: ["s"], compute: "d", check: "3 + 2" });
  expect(raw.steps[0].compute).toBe("s = 2 +* 3");
});
it("refuses a correction of a step that is not there", () => {
  expect(patched(raw, { steps: [{ step: 4, compute: "x = 1" }] })).toBeNull();
  expect(patched(raw, { steps: [{ step: 0, compute: "x = 1" }] })).toBeNull();
});

it("knows when a question asks for two named values", () => {
  expect(wantsSeveral("Fit a line to the points. Give b0 and b1.")).toBe(true);
  expect(wantsSeveral("Solve the system. Find x, y and z.")).toBe(true);
  expect(wantsSeveral("Find the covariance of X and Y.")).toBe(false);
  expect(wantsSeveral("Find the angle between a and b.")).toBe(false);
});

afterEach(() => void vi.unstubAllGlobals());
it("asks for the broken line only, not for the whole solution again", async () => {
  const replies = [raw, { steps: [{ step: 1, compute: "s = 2 + 3" }] }];
  const asked: string[] = [];
  const stages: string[] = [];
  vi.stubGlobal("fetch", async (url: string | URL, init?: RequestInit) => {
    if (!String(url).includes("model.test")) throw new TypeError("nothing is listening");
    asked.push(String(init?.body));
    return new Response(`data: ${JSON.stringify({ choices: [{ delta: { content: JSON.stringify(replies[asked.length - 1]) } }] })}\n\ndata: [DONE]\n\n`, { headers: { "content-type": "text/event-stream" } });
  });
  const s = await solveProblem({ provider: "lmstudio", model: "m", baseUrl: "http://model.test/v1" }, "Find 2 + 3.", "", undefined, (m) => stages.push(m));
  expect(asked).toHaveLength(2);
  expect(stages.map((m) => m.split(" ").slice(0, 2).join(" "))).toEqual(["Writing the", "The calculator"]);
  expect(asked[1]).toContain("Send only the corrections");
  expect(s.answer).toContain("5");
});
