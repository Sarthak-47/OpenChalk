import type { Draw } from "./events";
import type { Rect } from "./layout";
import type { Geometry, Label, Pt, Stroke } from "./shapes";

/**
 * Nodes joined by named arrows: threads and locks, servers, states, the nodes
 * of a B+ tree. In rows from top to bottom when the arrows only go one way,
 * round in a ring when they lead back to where they started.
 */

type Graph = Extract<Draw, { shape: "graph" }>;

const YELLOW = "#f6d565";
const BLUE = "#a3d2ee";
const NODE_H = 54;
const ROW = 118;

export function nodesOf(d: Graph): string[] {
  return [...new Set([...d.nodes, ...d.edges.flatMap((e) => [e.from, e.to])])].slice(0, 10);
}

/** The row of each node, or null when the arrows go round in a circle. */
export function rowsOf(d: Graph): string[][] | null {
  const nodes = nodesOf(d);
  const row = new Map(nodes.map((n) => [n, 0]));
  for (let pass = 0; pass <= nodes.length; pass++) {
    let moved = false;
    for (const e of d.edges) {
      const under = (row.get(e.from) ?? 0) + 1;
      if (!row.has(e.to) || !row.has(e.from) || row.get(e.to)! >= under) continue;
      row.set(e.to, under);
      moved = true;
    }
    if (!moved) {
      const rows: string[][] = [];
      for (const n of nodes) (rows[row.get(n)!] ??= []).push(n);
      return rows.length <= 5 && rows.every((r) => r.length <= 5) ? rows : null;
    }
  }
  return null;
}

export function graphHeight(d: Graph): number {
  const rows = rowsOf(d);
  return rows ? NODE_H + 24 + (rows.length - 1) * ROW : nodesOf(d).length <= 4 ? 330 : 400;
}

export function graph(d: Graph, r: Rect): Geometry {
  const strokes: Stroke[] = [];
  const labels: Label[] = [];
  const nodes = nodesOf(d);
  const rows = rowsOf(d);
  const widest = rows ? Math.max(...rows.map((x) => x.length)) : 3;
  const most = Math.min(230, r.w / widest - 18);
  const wide = (n: string) => Math.max(64, Math.min(most, 30 + n.length * 12.5));
  const at = new Map<string, Pt>();
  if (rows) rows.forEach((names, y) => names.forEach((n, i) => at.set(n, [r.x + ((i + 0.5) * r.w) / names.length, r.y + 12 + NODE_H / 2 + y * ROW])));
  else
    nodes.forEach((n, i) => {
      const a = -Math.PI + (i * 2 * Math.PI) / nodes.length;
      const half = Math.max(...nodes.map(wide)) / 2;
      at.set(n, [r.x + r.w / 2 + Math.cos(a) * (r.w / 2 - half - 6), r.y + r.h / 2 + Math.sin(a) * (r.h / 2 - NODE_H / 2 - 8)]);
    });
  for (const n of nodes) {
    const [x, y] = at.get(n)!;
    const w = wide(n);
    strokes.push({ kind: "rect", x: x - w / 2, y: y - NODE_H / 2, w, h: NODE_H, color: BLUE });
    labels.push({ x, y: y + 8, text: n, anchor: "middle", size: Math.max(13, Math.min(23, (w - 12) / (n.length * 0.56))) });
  }
  /** Where the line from the middle of a node leaves its box. */
  const edge = (n: string, to: Pt, gap: number): Pt => {
    const [x, y] = at.get(n)!;
    const [dx, dy] = [to[0] - x, to[1] - y];
    const t = Math.min((wide(n) / 2 + gap) / (Math.abs(dx) || 1e-9), (NODE_H / 2 + gap) / (Math.abs(dy) || 1e-9));
    return [x + dx * t, y + dy * t];
  };
  const pairs = new Set<string>();
  for (const e of d.edges) {
    const [a, b] = [at.get(e.from), at.get(e.to)];
    if (!a || !b || e.from === e.to || pairs.has(`${e.from}|${e.to}`)) continue;
    pairs.add(`${e.from}|${e.to}`);
    // There and back again: two arrows side by side.
    const both = d.edges.some((x) => x.from === e.to && x.to === e.from);
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const off: Pt = both ? [(-(b[1] - a[1]) / len) * 11, ((b[0] - a[0]) / len) * 11] : [0, 0];
    const shift = (p: Pt): Pt => [p[0] + off[0], p[1] + off[1]];
    const [p, q] = [shift(edge(e.from, b, 3)), shift(edge(e.to, a, 5))];
    strokes.push({ kind: "line", pts: [p, q], color: YELLOW, width: 2.2 });
    if (d.directed) {
      const ang = Math.atan2(q[1] - p[1], q[0] - p[0]);
      const tip = (t: number): Pt => [q[0] - 12 * Math.cos(ang + t), q[1] - 12 * Math.sin(ang + t)];
      strokes.push({ kind: "line", pts: [tip(-0.45), q, tip(0.45)], color: YELLOW, width: 2.2 });
    }
    if (e.label) {
      const steep = Math.abs(q[1] - p[1]) > Math.abs(q[0] - p[0]) * 0.35;
      const right = both ? off[0] >= 0 : (p[0] + q[0]) / 2 >= r.x + r.w / 2;
      // Arrows that cross do so in the middle, so slanted ones are named nearer their start.
      const at50 = rows && Math.abs(q[0] - p[0]) > 40 ? 0.3 : 0.5;
      const mid: Pt = [p[0] + (q[0] - p[0]) * at50, p[1] + (q[1] - p[1]) * at50];
      labels.push({ x: mid[0] + (steep ? (right ? 10 : -10) : 0), y: mid[1] + (steep ? 5 : off[1] > 0 ? 24 : -9), text: e.label, anchor: steep ? (right ? "start" : "end") : "middle", size: e.label.length > 16 ? 16 : 19, color: YELLOW });
    }
  }
  return { strokes, labels };
}
