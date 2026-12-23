import { describe, expect, it } from "vitest";
import type { Draw } from "./events";
import { BOARD_H, BOARD_W, BoardLayout } from "./layout";
import { geometry, subscripts } from "./shapes";

const math = (id: string): Draw => ({ t: "draw", id, shape: "math", latex: "V = IR" });
const box = (id: string): Draw => ({ t: "draw", id, shape: "box", label: "Node" });

const inside = (r: { x: number; y: number; w: number; h: number }) =>
  r.x >= 0 && r.y >= 0 && r.x + r.w <= BOARD_W && r.y + r.h <= BOARD_H;

describe("board layout", () => {
  it("writes top to bottom in the left column first", () => {
    const l = new BoardLayout();
    const a = l.place(math("a")).rect;
    const b = l.place(math("b")).rect;
    expect(b.x).toBe(a.x);
    expect(b.y).toBeGreaterThan(a.y);
  });

  it("puts boxes side by side", () => {
    const l = new BoardLayout();
    const a = l.place(box("a")).rect;
    const b = l.place(box("b")).rect;
    expect(b.y).toBe(a.y);
    expect(b.x).toBeGreaterThan(a.x + a.w);
  });

  it("moves to the right column, then a new page, and stays on the board", () => {
    const l = new BoardLayout();
    let pages = 0;
    let usedRight = false;
    for (let i = 0; i < 30; i++) {
      const { rect, newPage } = l.place(math(String(i)));
      if (newPage) pages++;
      if (rect.x > BOARD_W / 2) usedRight = true;
      expect(inside(rect)).toBe(true);
    }
    expect(usedRight).toBe(true);
    expect(pages).toBeGreaterThan(0);
  });

  it("centres wide diagrams across both columns", () => {
    const l = new BoardLayout();
    const r = l.place({ t: "draw", id: "f", shape: "flow", nodes: ["a", "b", "c", "d", "e"] }).rect;
    expect(r.x + r.w / 2).toBeCloseTo(BOARD_W / 2);
  });
});

it("writes V_th on a drawing with a subscript, and leaves other underscores", () => {
  expect(subscripts("V_th")).toEqual([{ text: "V" }, { text: "th", sub: true }]);
  expect(subscripts("R_{1} = 4 Ω")).toEqual([{ text: "R" }, { text: "1", sub: true }, { text: " = 4 Ω" }]);
  expect(subscripts("max_iter")).toEqual([{ text: "max_iter" }]);
  expect(subscripts("12 V")).toEqual([{ text: "12 V" }]);
});

it("draws R1 in series with R2 parallel to R3", () => {
  const d = { t: "draw", id: "c", shape: "circuit", layout: "series", elements: [{ kind: "V", label: "24 V" }, { kind: "R", label: "R1" }, { kind: "R", label: "R2", across: true }, { kind: "R", label: "R3", across: true }] } as const;
  const { labels } = geometry(d as unknown as Parameters<typeof geometry>[0], { x: 0, y: 0, w: 600, h: 300 });
  const at = Object.fromEntries(labels.map((l) => [l.text, l]));
  expect(at.R1.y).toBeLessThan(at.R2.y); // R1 on the top wire
  expect(at.R2.y).toBe(at.R3.y); // the other two side by side
  expect(at.R1.x).toBeLessThan(at.R2.x);
  expect(at.R2.x).toBeLessThan(at.R3.x);
});
