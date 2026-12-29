import { describe, expect, it } from "vitest";
import type { BoardEvent } from "../whiteboard/events";
import { checkWritten, givesAway, inDegrees, loadInPlace, misfit, onSlope, sameDrawing, TurnIds, withResult } from "./live-turn";

const math = (latex: string, calc?: string) => ({ t: "draw", id: "d1", shape: "math", latex, calc }) as Extract<BoardEvent, { t: "draw" }>;

describe("a beam from the words of the problem", () => {
  const beam = { t: "draw", id: "b", shape: "beam", supports: [{ type: "pin", at: 0 }, { type: "roller", at: 1 }], loads: [{ type: "point", at: 0.25, label: "12 kN" }] } as Parameters<typeof loadInPlace>[0];
  const at = (about: string) => (loadInPlace(beam, about) as unknown as { loads: { at: number }[] }).loads[0].at;
  it("puts the load where it belongs", () => {
    expect(at("a 6 m simply supported beam with a 12 kN point load 2 m from the left support")).toBeCloseTo(1 / 3);
    expect(at("A beam with a span of 8 m carries 5 kN at 2 m from the right end")).toBeCloseTo(0.75);
    expect(at("beam reactions")).toBe(0.25);
  });
});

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
  it("leaves a rough count alone", async () => {
    expect(await checkWritten(math("\\text{Levels} \\approx 4", "log(1000000)/log(1000000)"), [])).toMatchObject({ event: { latex: "\\text{Levels} \\approx 4" } });
  });
  it("knows the same drawing under another name", () => {
    const code = (id: string, text: string) => ({ t: "draw" as const, id, shape: "code" as const, code: text });
    expect(sameDrawing(code("d1", "lock(A);\n  lock(B);"))).toBe(sameDrawing(code("d2", "lock(A); lock(B);")));
    expect(sameDrawing(code("d1", "lock(A)"))).not.toBe(sameDrawing(code("d1", "lock(B)")));
  });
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
    expect(withResult("E = 0.5 \\cdot 2 \\cdot 3^2", "9")).toBe("E = 0.5 \\cdot 2 \\cdot 3^2 = 9");
    expect(withResult("I = \\frac{12}{4000} = 5\\ \\text{mA}", "0.003")).toBe("I = \\frac{12}{4000} = 3\\ \\text{mA}");
  });
  // The first of these taught a student that R_B = 0.67 kN.
  it.each([
    ["R_B \\times 6 - 12 \\times 2 = 0", "(12*2)/6"],
    ["\\sum M_A = 0 \\\\ R_B \\cdot 6 - 12 \\cdot 2 = 0", "(12*2)/6"],
    ["12 - 2 I - 4 I = 0", "12/6"],
    ["\\sum F_y = 0", "8+4"],
    ["R_A + R_B = 12\\ \\text{kN}", "12-4"],
    ["6 R_B = 24", "24/6"],
  ])("never changes a number in the equation %s", async (latex, calc) => {
    expect(await checkWritten(math(latex, calc), [])).toEqual({ event: { ...math(latex), calc: undefined } });
  });
  it.each([
    ["R_B = \\frac{24}{6} = 5\\ \\text{kN}", "24/6", "R_B = \\frac{24}{6} = 4\\ \\text{kN}"],
    ["\\hat{y} = 3", "2*2", "\\hat{y} = 4"],
    ["f(2) = 5", "2^2", "f(2) = 4"],
    ["\\frac{dL}{dw} = 5", "2^2", "\\frac{dL}{dw} = 4"],
    ["KE = 8\\ \\text{J}", "0.5*2*3^2", "KE = 9\\ \\text{J}"],
  ])("still puts right the result in %s", async (latex, calc, now) => {
    expect((await checkWritten(math(latex, calc), [])).event).toMatchObject({ latex: now });
  });

  it("leaves a formula a formula, and words words", async () => {
    expect((await checkWritten(math("\\tau = R \\cdot C", "10000*0.0001"), [])).event).toMatchObject({ latex: "\\tau = R \\cdot C" });
    expect((await checkWritten(math("P = 500 times 9.8 times 0.5", "500*9.8*0.5"), [])).event).toMatchObject({ latex: "P = 500 \\times 9.8 \\times 0.5" });
    expect((await checkWritten(math("Ultimatum sent to Serbia on 23 July"), [])).event).toMatchObject({ latex: "\\text{Ultimatum sent to Serbia on 23 July}" });
  });
});

describe("pictures that do not fit", () => {
  const circuit = (...labels: string[]) => ({ t: "draw", id: "d2", shape: "circuit", layout: "series", elements: labels.map((label) => ({ kind: "R", label })) }) as Extract<BoardEvent, { t: "draw" }>;
  const plot = (fn: string) => ({ t: "draw", id: "d2", shape: "plot", fn, domain: [0, 5] }) as Extract<BoardEvent, { t: "draw" }>;
  // All from real lessons.
  it("does not draw a beam or a war as a circuit", () => {
    expect(misfit(circuit("Load 12 kN", "Support A", "Support B"))).toContain('"beam"');
    expect(misfit(circuit("Simply Supported Beam", "12 kN Load"))).toContain('"beam"');
    expect(misfit(circuit("Engine", "Car"))).not.toBeNull();
    expect(misfit(circuit("Austria declares war", "Russia mobilises"))).toBe("");
    expect(misfit({ t: "draw", id: "d3", shape: "network", layers: [2, 1, 2], labels: ["Triple Alliance", "The Event", "Triple Entente"] } as Extract<BoardEvent, { t: "draw" }>)).toContain("only for neurons");
  });
  it.each([["10 V", "R1 = 2 Ω"], ["5 V", "10 kΩ", "100 μF"], ["12 V", "R_eq", "bulb"], ["Battery", "Charging R", "Flash Capacitor"], ["Vs", "Rth"], ["R_series", "6k"], ["9 V", "C1"], [""]])("draws the circuit %s %s", (...labels) => {
    expect(misfit(circuit(...labels.filter((l) => l !== undefined)))).toBeNull();
  });
  it("asks again for a graph that would be empty", () => {
    expect(misfit(plot("V_source * (1 - exp(-t/tau))"))).toContain("letters without a value");
    expect(misfit(plot("9*(1 - exp(-x/2))"))).toBeNull();
    expect(misfit(plot("x^2 - 4*x + 3"))).toBeNull();
  });
});

describe("angles in degrees", () => {
  const none = async () => null;
  it.each([
    ["N = 49.05 \\cos(30^\\circ) = 42.48\\ \\text{N}", "49.05*cos(30)"],
    ["F_x = 100 \\cos(60^\\circ) = 50", "100*cos(60)"],
    ["\\theta = \\tan^{-1}(0.75) = 36.87^\\circ", "atan(0.75)"],
    ["W_x = 5 \\cdot 9.81 \\sin(30°) = 24.53", "5*9.81*sin(30)"],
    ["N = 49.05 \\cos(30^\\circ) = 42.48", "49.05*cos(30*pi/180)"],
    ["N = 49.05 \\cos(30^\\circ) = 42.48", "49.05*cos(30 deg)"],
  ])("leaves %s alone", async (latex, calc) => {
    expect(await checkWritten(math(latex, calc), [], none)).toMatchObject({ event: { latex } });
  });
  it("still corrects a wrong value, in degrees", async () => {
    expect((await checkWritten(math("N = 49.05 \\cos(30^\\circ) = 24.5", "49.05*cos(30)"), [], none)).event).toMatchObject({ latex: "N = 49.05 \\cos(30^\\circ) = 42.479" });
  });
  it("turns nested angles, and nothing without a degree sign", () => {
    expect(inDegrees("2*sin(30)+cos((10+20))", "x^\\circ")).toBe("2*sin((30)*pi/180)+cos(((10+20))*pi/180)");
    expect(inDegrees("sin(1)", "y = \\sin(1)")).toBe("sin(1)");
  });
  it.each(["P = 500 times 9.8 times 0.5", "P = 500 \times 9.8 \times 0.5"])("never puts the result in place of a factor: %s", async (latex) => {
    const { event } = await checkWritten(math(latex, "500*9.8*0.5"), [], none);
    expect((event as { latex: string }).latex).toMatch(/9\.8.*0\.5/);
  });
});

describe("a block on a slope", () => {
  const block = { t: "draw", id: "f", shape: "free_body", body: "block", forces: [{ label: "N", angle_deg: 90 }] } as Extract<BoardEvent, { t: "draw" }>;
  it("takes the angle from the lesson", () => {
    expect(onSlope(block, "a 5 kg block on a 25 degree incline")).toMatchObject({ slope_deg: 25 });
    expect(onSlope(block, "a block on an incline of $40^\\circ$")).toMatchObject({ slope_deg: 40 });
    expect(onSlope(block, "a block on a table")).toBe(block);
    expect(onSlope(block, "a crate slides down a rough slope")).toMatchObject({ slope_deg: 30 });
    expect(onSlope(block, "slope and deflection of a beam")).toBe(block);
  });
});
