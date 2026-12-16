import type { Draw } from "./events";
import type { Rect } from "./layout";

/**
 * Geometry for every board shape, as plain strokes (polylines, circles,
 * arcs) in board coordinates. The renderer turns strokes into hand-drawn
 * paths with rough.js and animates the pen along them in order.
 */

export type Pt = [number, number];
export type Stroke =
  | { kind: "line"; pts: Pt[]; color?: string; width?: number }
  | { kind: "circle"; c: Pt; d: number; color?: string }
  | { kind: "rect"; x: number; y: number; w: number; h: number; color?: string; fill?: string }
  | { kind: "ellipse"; c: Pt; w: number; h: number; color?: string };

export interface Label {
  x: number;
  y: number;
  text: string;
  size?: number;
  anchor?: "start" | "middle" | "end";
  color?: string;
}

export interface Geometry {
  strokes: Stroke[];
  labels: Label[];
}

export const CHALK = "#f3efe4";
export const YELLOW = "#f2d16b";
export const BLUE = "#8ecae6";
export const PINK = "#f4a6b7";

const deg = (a: number) => (a * Math.PI) / 180;

/** Arrow from a to b with a two-line head. */
export function arrow(a: Pt, b: Pt, color = CHALK, head = 16): Stroke[] {
  const ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
  const h1: Pt = [b[0] - head * Math.cos(ang - 0.45), b[1] - head * Math.sin(ang - 0.45)];
  const h2: Pt = [b[0] - head * Math.cos(ang + 0.45), b[1] - head * Math.sin(ang + 0.45)];
  return [
    { kind: "line", pts: [a, b], color },
    { kind: "line", pts: [h1, b, h2], color },
  ];
}

/* ---------- circuit symbols, drawn along a segment from p to q ---------- */

type Elem = { kind: "R" | "C" | "L" | "V" | "I" | "SW" | "wire"; label: string };

/** Map local (u along the segment, v across it) to board points. */
function frame(p: Pt, q: Pt) {
  const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
  const ux = (q[0] - p[0]) / len;
  const uy = (q[1] - p[1]) / len;
  return { len, at: (u: number, v: number): Pt => [p[0] + ux * u - uy * v, p[1] + uy * u + ux * v] };
}

export function element(e: Elem, p: Pt, q: Pt): Stroke[] {
  const { len, at } = frame(p, q);
  const body = Math.min(70, len * 0.6);
  const s = (len - body) / 2;
  const lead = (): Stroke[] => [
    { kind: "line", pts: [at(0, 0), at(s, 0)] },
    { kind: "line", pts: [at(s + body, 0), at(len, 0)] },
  ];
  switch (e.kind) {
    case "wire":
      return [{ kind: "line", pts: [p, q] }];
    case "R": {
      const pts: Pt[] = [at(s, 0)];
      const n = 6;
      for (let i = 0; i < n; i++) pts.push(at(s + ((i + 0.5) * body) / n, i % 2 ? 11 : -11));
      pts.push(at(s + body, 0));
      return [...lead(), { kind: "line", pts }];
    }
    case "C": {
      const mid = len / 2;
      return [
        { kind: "line", pts: [at(0, 0), at(mid - 7, 0)] },
        { kind: "line", pts: [at(mid + 7, 0), at(len, 0)] },
        { kind: "line", pts: [at(mid - 7, -20), at(mid - 7, 20)] },
        { kind: "line", pts: [at(mid + 7, -20), at(mid + 7, 20)] },
      ];
    }
    case "L": {
      const pts: Pt[] = [];
      const bumps = 4;
      const r = body / bumps / 2;
      for (let b = 0; b < bumps; b++) {
        for (let k = 0; k <= 8; k++) {
          const t = Math.PI - (k / 8) * Math.PI;
          pts.push(at(s + r + b * 2 * r + r * Math.cos(t), -r * Math.sin(t)));
        }
      }
      return [...lead(), { kind: "line", pts }];
    }
    case "V":
    case "I": {
      const c = at(len / 2, 0);
      const d = Math.min(52, body);
      const strokes: Stroke[] = [
        { kind: "line", pts: [at(0, 0), at(len / 2 - d / 2, 0)] },
        { kind: "line", pts: [at(len / 2 + d / 2, 0), at(len, 0)] },
        { kind: "circle", c, d },
      ];
      if (e.kind === "I") strokes.push(...arrow(at(len / 2 - d / 3, 0), at(len / 2 + d / 3, 0), CHALK, 9));
      else {
        // + near p, − near q
        strokes.push({ kind: "line", pts: [at(len / 2 - 12, -6), at(len / 2 - 12, 6)] });
        strokes.push({ kind: "line", pts: [at(len / 2 - 18, 0), at(len / 2 - 6, 0)] });
        strokes.push({ kind: "line", pts: [at(len / 2 + 7, 0), at(len / 2 + 17, 0)] });
      }
      return strokes;
    }
    case "SW":
      return [
        { kind: "line", pts: [at(0, 0), at(s, 0)] },
        { kind: "line", pts: [at(s, 0), at(s + body * 0.95, -22)] },
        { kind: "line", pts: [at(s + body, 0), at(len, 0)] },
      ];
  }
}

function circuit(d: Extract<Draw, { shape: "circuit" }>, r: Rect): Geometry {
  const strokes: Stroke[] = [];
  const labels: Label[] = [];
  const x0 = r.x + 70;
  const x1 = r.x + r.w - 40;
  const y0 = r.y + 50;
  const y1 = r.y + r.h - 40;
  const sources = d.elements.filter((e) => e.kind === "V" || e.kind === "I");
  const others = d.elements.filter((e) => e.kind !== "V" && e.kind !== "I");
  const source = sources[0] ?? { kind: "wire" as const, label: "" };

  // Source on the left edge, drawn bottom → top so + is at the top.
  strokes.push(...element(source, [x0, y1], [x0, y0]));
  if (source.label) labels.push({ x: x0 - 34, y: (y0 + y1) / 2 + 8, text: source.label, anchor: "end", color: YELLOW });

  if (d.layout === "parallel") {
    const n = Math.max(others.length, 1);
    const xs = Array.from({ length: n }, (_, i) => x0 + ((i + 1) * (x1 - x0)) / n);
    strokes.push({ kind: "line", pts: [[x0, y0], [xs[n - 1], y0]] });
    strokes.push({ kind: "line", pts: [[x0, y1], [xs[n - 1], y1]] });
    others.forEach((e, i) => {
      strokes.push(...element(e, [xs[i], y0], [xs[i], y1]));
      if (e.label) labels.push({ x: xs[i] + 22, y: (y0 + y1) / 2 + 8, text: e.label, color: YELLOW });
    });
  } else {
    // Series loop: elements along the top, then down the right side.
    const top = others.slice(0, 3);
    const right = others.slice(3, 4);
    const bottom = others.slice(4);
    const seg = (a: Pt, b: Pt, items: Elem[], side: "top" | "right" | "bottom") => {
      if (items.length === 0) {
        strokes.push({ kind: "line", pts: [a, b] });
        return;
      }
      const n = items.length;
      for (let i = 0; i < n; i++) {
        const p: Pt = [a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n];
        const q: Pt = [a[0] + ((b[0] - a[0]) * (i + 1)) / n, a[1] + ((b[1] - a[1]) * (i + 1)) / n];
        strokes.push(...element(items[i], p, q));
        const mx = (p[0] + q[0]) / 2;
        const my = (p[1] + q[1]) / 2;
        if (items[i].label) {
          if (side === "top") labels.push({ x: mx, y: my - 30, text: items[i].label, anchor: "middle", color: YELLOW });
          else if (side === "right") labels.push({ x: mx + 28, y: my + 8, text: items[i].label, color: YELLOW });
          else labels.push({ x: mx, y: my + 44, text: items[i].label, anchor: "middle", color: YELLOW });
        }
      }
    };
    seg([x0, y0], [x1, y0], top, "top");
    seg([x1, y0], [x1, y1], right, "right");
    seg([x1, y1], [x0, y1], bottom, "bottom");
  }
  return { strokes, labels };
}

function freeBody(d: Extract<Draw, { shape: "free_body" }>, r: Rect): Geometry {
  const cx = r.x + r.w / 2;
  const cy = r.y + r.h / 2;
  const bw = 120;
  const bh = 90;
  const strokes: Stroke[] = [{ kind: "rect", x: cx - bw / 2, y: cy - bh / 2, w: bw, h: bh }];
  const labels: Label[] = [{ x: cx, y: cy + 9, text: d.body, anchor: "middle", size: 24 }];
  for (const f of d.forces) {
    const a = deg(f.angle_deg);
    const dx = Math.cos(a);
    const dy = -Math.sin(a);
    // Start at the box edge in that direction.
    const t = Math.min(Math.abs(bw / 2 / (dx || 1e-9)), Math.abs(bh / 2 / (dy || 1e-9)));
    const start: Pt = [cx + dx * t, cy + dy * t];
    const end: Pt = [start[0] + dx * 110, start[1] + dy * 110];
    strokes.push(...arrow(start, end, BLUE));
    labels.push({ x: end[0] + dx * 22, y: end[1] + dy * 22 + 8, text: f.label, anchor: "middle", color: BLUE });
  }
  return { strokes, labels };
}

function beam(d: Extract<Draw, { shape: "beam" }>, r: Rect): Geometry {
  const x0 = r.x + 60;
  const x1 = r.x + r.w - 60;
  const y = r.y + 120;
  const X = (t: number) => x0 + t * (x1 - x0);
  const strokes: Stroke[] = [{ kind: "rect", x: x0, y: y - 9, w: x1 - x0, h: 18 }];
  const labels: Label[] = [];
  for (const s of d.supports) {
    const x = X(s.at);
    if (s.type === "fixed") {
      const wx = s.at < 0.5 ? x0 : x1;
      const dir = s.at < 0.5 ? -1 : 1;
      strokes.push({ kind: "line", pts: [[wx, y - 45], [wx, y + 45]] });
      for (let k = -40; k <= 40; k += 16) strokes.push({ kind: "line", pts: [[wx, y + k], [wx + dir * 14, y + k + 12]] });
    } else {
      strokes.push({ kind: "line", pts: [[x, y + 9], [x - 20, y + 42], [x + 20, y + 42], [x, y + 9]] });
      if (s.type === "roller") {
        strokes.push({ kind: "circle", c: [x - 10, y + 50], d: 14 });
        strokes.push({ kind: "circle", c: [x + 10, y + 50], d: 14 });
      } else strokes.push({ kind: "line", pts: [[x - 28, y + 46], [x + 28, y + 46]] });
    }
  }
  for (const l of d.loads) {
    const x = X(l.at);
    if (l.type === "point") {
      strokes.push(...arrow([x, y - 85], [x, y - 11], PINK));
      labels.push({ x, y: y - 95, text: l.label, anchor: "middle", color: PINK });
    } else if (l.type === "udl") {
      const xe = X(l.to ?? Math.min(1, l.at + 0.3));
      strokes.push({ kind: "line", pts: [[x, y - 60], [xe, y - 60]], color: PINK });
      const n = Math.max(3, Math.round((xe - x) / 45));
      for (let i = 0; i <= n; i++) strokes.push(...arrow([x + ((xe - x) * i) / n, y - 60], [x + ((xe - x) * i) / n, y - 11], PINK, 9));
      labels.push({ x: (x + xe) / 2, y: y - 72, text: l.label, anchor: "middle", color: PINK });
    } else {
      const pts: Pt[] = [];
      for (let k = 0; k <= 12; k++) {
        const a = deg(200 - k * 22);
        pts.push([x + 34 * Math.cos(a), y - 34 * Math.sin(a)]);
      }
      strokes.push({ kind: "line", pts, color: PINK });
      strokes.push(...arrow(pts[pts.length - 2], pts[pts.length - 1], PINK, 10));
      labels.push({ x, y: y - 48, text: l.label, anchor: "middle", color: PINK });
    }
  }
  if (d.span) {
    const yd = y + 90;
    strokes.push(...arrow([(x0 + x1) / 2, yd], [x0, yd], CHALK, 10), ...arrow([(x0 + x1) / 2, yd], [x1, yd], CHALK, 10));
    labels.push({ x: (x0 + x1) / 2, y: yd + 32, text: d.span, anchor: "middle" });
  }
  return { strokes, labels };
}

function flow(d: Extract<Draw, { shape: "flow" }>, r: Rect): Geometry {
  const n = d.nodes.length;
  const gap = 46;
  const bw = (r.w - gap * (n - 1)) / n;
  const strokes: Stroke[] = [];
  const labels: Label[] = [];
  d.nodes.forEach((label, i) => {
    const x = r.x + i * (bw + gap);
    strokes.push({ kind: "rect", x, y: r.y + 20, w: bw, h: 78 });
    labels.push({ x: x + bw / 2, y: r.y + 67, text: label, anchor: "middle", size: label.length > 12 ? 20 : 24 });
    if (i < n - 1) strokes.push(...arrow([x + bw + 4, r.y + 59], [x + bw + gap - 4, r.y + 59], YELLOW, 11));
  });
  return { strokes, labels };
}

function plot(d: Extract<Draw, { shape: "plot" }> & { points?: { x: number; y: number | null }[] }, r: Rect): Geometry {
  const pad = 36;
  const strokes: Stroke[] = [];
  const labels: Label[] = [];
  const pts = (d.points ?? []).filter((p): p is { x: number; y: number } => p.y !== null);
  const [xa, xb] = d.domain;
  const ys = pts.map((p) => p.y);
  let ya = Math.min(0, ...ys);
  let yb = Math.max(0, ...ys);
  if (!Number.isFinite(ya) || ya === yb) {
    ya = -1;
    yb = 1;
  }
  const X = (x: number) => r.x + pad + ((x - xa) / (xb - xa)) * (r.w - 2 * pad);
  const Y = (y: number) => r.y + r.h - pad - ((y - ya) / (yb - ya)) * (r.h - 2 * pad);
  const x0 = Math.min(Math.max(0, xa), xb);
  strokes.push(...arrow([r.x + pad - 10, Y(0)], [r.x + r.w - pad + 14, Y(0)], CHALK, 10));
  strokes.push(...arrow([X(x0), r.y + r.h - pad + 10], [X(x0), r.y + pad - 14], CHALK, 10));
  labels.push({ x: r.x + r.w - pad + 18, y: Y(0) + 24, text: "x", size: 20 });
  // Draw the curve as runs of defined points.
  let run: Pt[] = [];
  const flush = () => {
    if (run.length > 1) strokes.push({ kind: "line", pts: run, color: YELLOW, width: 3 });
    run = [];
  };
  for (const p of d.points ?? []) {
    if (p.y === null || Math.abs(p.y) > 1e6) flush();
    else run.push([X(p.x), Y(p.y)]);
  }
  flush();
  if (d.label) labels.push({ x: r.x + r.w - pad, y: r.y + pad, text: d.label, anchor: "end", color: YELLOW, size: 22 });
  return { strokes, labels };
}

/** Geometry for one draw event in its slot. Text and math are handled by the renderer. */
export function geometry(d: Draw & { points?: { x: number; y: number | null }[] }, r: Rect): Geometry {
  switch (d.shape) {
    case "box":
      return { strokes: [{ kind: "rect", x: r.x, y: r.y + 10, w: r.w, h: r.h - 20 }], labels: [{ x: r.x + r.w / 2, y: r.y + r.h / 2 + 9, text: d.label, anchor: "middle", size: 26 }] };
    case "circle":
      return { strokes: [{ kind: "ellipse", c: [r.x + r.w / 2, r.y + r.h / 2], w: r.w, h: r.h - 10 }], labels: [{ x: r.x + r.w / 2, y: r.y + r.h / 2 + 9, text: d.label, anchor: "middle", size: 26 }] };
    case "circuit":
      return circuit(d, r);
    case "free_body":
      return freeBody(d, r);
    case "beam":
      return beam(d, r);
    case "flow":
      return flow(d, r);
    case "plot":
      return plot(d, r);
    default:
      return { strokes: [], labels: [] };
  }
}

/** Arrow between two placed items, edge to edge. */
export function connector(a: Rect, b: Rect): [Pt, Pt] {
  const ca: Pt = [a.x + a.w / 2, a.y + a.h / 2];
  const cb: Pt = [b.x + b.w / 2, b.y + b.h / 2];
  const edge = (r: Rect, from: Pt, to: Pt): Pt => {
    const dx = to[0] - from[0];
    const dy = to[1] - from[1];
    const t = Math.min(Math.abs(r.w / 2 / (dx || 1e-9)), Math.abs(r.h / 2 / (dy || 1e-9)));
    return [from[0] + dx * t, from[1] + dy * t];
  };
  return [edge(a, ca, cb), edge(b, cb, ca)];
}
