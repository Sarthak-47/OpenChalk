import { describe, expect, it } from "vitest";
import type { BoardEvent } from "../whiteboard/events";
import { checkWritten, givesAway, TurnIds, withResult } from "./live-turn";

const math = (latex: string, calc?: string) => ({ t: "draw", id: "d1", shape: "math", latex, calc }) as Extract<BoardEvent, { t: "draw" }>;

describe("ids across turns", () => {
  it("gives every turn its own, and still finds what is on the board", () => {
    const ids = new TurnIds(2, new Set(["t1-d1"]));
    expect(ids.apply({ t: "annotate", target: "t1-d1", op: "circle" })).toMatchObject({ target: "t1-d1" });
    expect(ids.apply({ t: "say", id: "s1", text: "Hi" })).toMatchObject({ id: "t2-s1" });
    expect(ids.apply({ ...math("a"), at: { say: "s1", word: "Hi" } })).toMatchObject({ id: "t2-d1", at: { say: "t2-s1" } });
    expect(ids.apply({ t: "annotate", target: "d1", op: "circle" })).toMatchObject({ target: "t2-d1" });
    expect(ids.apply(math("b"))).toMatchObject({ id: "t2-d1.2" });
    expect(ids.apply({ t: "annotate", target: "nope", op: "circle" })).toBeNull();
  });
});

describe("checking what is written", () => {
  it("corrects a wrong sum before the student sees it", async () => {
    const r = await checkWritten(math("w_2 = 0.6 - 0.1(-4.8) = 1.18"), []);
    expect(r.event).toMatchObject({ latex: "w_2 = 0.6 - 0.1(-4.8) = 1.08" });
    expect(r.fix).toContain("1.08");
  });
  it("uses the calculator input, and never sends it to the browser", async () => {
    const r = await checkWritten(math("I = \\frac{12}{4000} = 3\\ \\text{mA}", "12/4000"), []);
    expect(r).toEqual({ event: { ...math("I = \\frac{12}{4000} = 3\\ \\text{mA}"), calc: undefined } });
    expect((await checkWritten(math("E = 8", "0.5*2*3^2"), [])).event).toMatchObject({ latex: "E = 9" });
  });
  it("writes out several values from SymPy", async () => {
    const run = async () => [{ ok: true as const, latex: "5,\\; 2", text: "[5, 2]", numbers: [5, 2] }];
    expect((await checkWritten(math("\\lambda = 4, 3", "eigenvals([[4,1],[2,3]])"), [], run)).event).toMatchObject({ latex: "\\lambda = 5,\\; 2" });
  });
  it("fills a matrix from the data", async () => {
    const run = async () => [{ ok: true as const, latex: "", text: "[[8, 8], [8, 8]]", numbers: [8, 8, 8, 8] }];
    const m = { t: "draw", id: "d1", shape: "matrix", name: "C", rows: [["2", "1"], ["1", "2"]], calc: "x" } as Extract<BoardEvent, { t: "draw" }>;
    const r = await checkWritten(m, [], run);
    expect(r.event).toMatchObject({ rows: [["8", "8"], ["8", "8"]] });
    expect(r.fix).toContain("[[8, 8], [8, 8]]");
  });
  it("holds back the answer while the student is still trying", () => {
    expect(givesAway("I = \\frac{12}{8} = 1.5\\ \\text{A}", "1.5 A", "What is the current with 8 ohms?")).toBe(true);
    expect(givesAway("I = \\frac{12}{8}", "1.5 A")).toBe(false);
    expect(givesAway("Put in 12", "12 V", "What if the source stays at 12 V?")).toBe(false);
    expect(givesAway("15.5", "1.5 A")).toBe(false);
  });
  it("adds a result that is missing", () => {
    expect(withResult("x = 3 + 4 = ", "7")).toBe("x = 3 + 4 = 7");
    expect(withResult("y = 2.5", "2.4")).toBe("y = 2.4");
  });
});
