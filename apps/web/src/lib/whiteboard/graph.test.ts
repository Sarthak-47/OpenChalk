import { describe, expect, it } from "vitest";
import { misfit, withoutChances } from "../tutor/live-turn";
import { parseEventLine, type Draw } from "./events";
import { graph, graphHeight, rowsOf } from "./graph";

const read = (o: object) => parseEventLine(JSON.stringify({ t: "draw", id: "d1", ...o })) as Draw;
type Graph = Extract<Draw, { shape: "graph" }>;

describe("things joined by arrows", () => {
  const locks = read({ shape: "graph", nodes: ["T1", "Lock A", "T2", "Lock B"], edges: [["T1", "Lock A", "holds"], ["Lock A", "T2", "wanted by"], ["T2", "Lock B", "holds"], ["Lock B", "T1", "wanted by"]] }) as Graph;
  const tree = read({ shape: "graph", nodes: [{ id: "r", label: "30 | 60" }, { id: "a", label: "10 | 20" }, { id: "b", label: "40 | 50" }], edges: [{ from: "r", to: "a" }, { from: "r", to: "b", label: "" }] }) as Graph;
  it("reads both ways of naming nodes", () => {
    expect(locks.edges[0]).toEqual({ from: "T1", to: "Lock A", label: "holds" });
    expect(tree.edges).toEqual([{ from: "30 | 60", to: "10 | 20", label: undefined }, { from: "30 | 60", to: "40 | 50", label: undefined }]);
  });
  it("puts a tree in rows and a circle in a ring", () => {
    expect(rowsOf(tree)).toEqual([["30 | 60"], ["10 | 20", "40 | 50"]]);
    expect(rowsOf(locks)).toBeNull();
  });
  it("stays inside its place", () => {
    for (const d of [locks, tree]) {
      const h = graphHeight(d);
      const g = graph(d, { x: 0, y: 0, w: 592, h });
      const pts = g.strokes.flatMap((s) => (s.kind === "line" ? s.pts : s.kind === "rect" ? [[s.x, s.y], [s.x + s.w, s.y + s.h]] : []));
      expect(pts.every(([x, y]) => x >= -1 && y >= -1 && x <= 593 && y <= h + 1)).toBe(true);
      expect(g.labels.length).toBe(d.edges.filter((e) => e.label).length + d.nodes.length);
    }
  });
  it("does not draw threads as neurons, or give a comparison made-up chances", () => {
    expect(misfit(read({ shape: "network", layers: [2, 2], labels: ["T1", "T2"] }))).toContain('"graph"');
    expect(misfit(read({ shape: "network", layers: [2, 3, 1], labels: ["input", "hidden", "output"] }))).toBeNull();
    const odd = read({ shape: "tree", root: "Indexes", branches: [{ p: "0.5", label: "Hash table" }, { p: "0.5", label: "B+ tree" }] });
    expect(withoutChances(odd, "Why do databases use B+ trees?")).toMatchObject({ shape: "graph", edges: [{ from: "Indexes", to: "Hash table" }, { from: "Indexes", to: "B+ tree" }] });
    expect(withoutChances(odd, "What is the probability of rain?")).toBe(odd);
  });
  it("takes code as lines or as one text", () => {
    expect(read({ shape: "code", code: ["lock(a)", "  lock(b)"] })).toMatchObject({ code: "lock(a)\n  lock(b)" });
    expect(read({ shape: "code", code: "x = 1\ny = 2\n" })).toMatchObject({ code: "x = 1\ny = 2" });
  });
});
