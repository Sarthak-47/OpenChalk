import { describe, expect, it } from "vitest";
import { readPlainly } from "../tutor/policy";
import { inkMessage, readInk, type Pt } from "./ink";

const eq = { what: "V = I R", rect: { x: 100, y: 100, w: 200, h: 76 } };
const circuit = { what: "circuit with 12 V, 4 kΩ", rect: { x: 700, y: 60, w: 500, h: 300 } };
const loop = (cx: number, cy: number, rx: number, ry: number): Pt[] => Array.from({ length: 24 }, (_, i) => [cx + rx * Math.cos((i / 23) * 6), cy + ry * Math.sin((i / 23) * 6)]);
const line = (x1: number, x2: number, y: number): Pt[] => Array.from({ length: 10 }, (_, i) => [x1 + ((x2 - x1) * i) / 9, y + (i % 2) * 4]);

describe("the student's chalk", () => {
  it("knows what was circled, and when it is only part of something", () => {
    expect(readInk([loop(200, 138, 125, 55)], [eq, circuit]).marks).toEqual(['circled "V = I R"']);
    expect(readInk([loop(900, 200, 50, 40)], [eq, circuit]).marks).toEqual(['circled part of "circuit with 12 V, 4 kΩ"']);
  });

  it("gives a sloppy circle to what it covers most", () => {
    const below = { what: "I = V / R", rect: { x: 100, y: 194, w: 200, h: 76 } };
    expect(readInk([loop(230, 200, 100, 42)], [eq, below]).marks).toEqual(['circled part of "I = V / R"']);
    expect(readInk([loop(600, 500, 100, 42)], [eq, below]).marks).toEqual([]);
  });

  it("tells underlining from crossing out", () => {
    expect(readInk([line(105, 290, 180)], [eq]).marks).toEqual(['underlined "V = I R"']);
    expect(readInk([line(110, 170, 178)], [eq]).marks).toEqual(['underlined part of "V = I R"']);
    expect(readInk([line(95, 305, 136)], [eq]).marks).toEqual(['crossed out "V = I R"']);
  });

  it("leaves handwriting for the vision model, including a zero or a minus sign", () => {
    const r = readInk([loop(200, 230, 20, 28), line(230, 260, 230), loop(600, 600, 30, 40)], [eq]);
    expect(r.marks).toEqual([]);
    expect(r.writing).toHaveLength(3);
    expect(readInk([loop(200, 230, 20, 28)], [eq]).near).toBe("V = I R");
    expect(readInk([loop(600, 600, 20, 28)], [eq]).near).toBeNull();
  });

  it("writes a message the help ladder reads correctly", () => {
    const circled = inkMessage({ marks: ['circled "V = I R"'], near: null }, "", "");
    const open = { tries: 0, step: 0, asked: "What is I?" };
    expect(readPlainly(circled, open)).toBe("confused");
    const tried = inkMessage({ marks: [], near: "V = I R" }, "I = 3 mA", "");
    expect(tried).toBe('On the board, I (the student) wrote next to "V = I R": I = 3 mA.');
    expect(readPlainly(tried, open)).toBeNull();
  });
});
