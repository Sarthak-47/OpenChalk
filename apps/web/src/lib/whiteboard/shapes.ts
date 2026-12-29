import type { Draw } from "./events";
import { graph } from "./graph";
import type { Rect } from "./layout";

/**
 * Geometry for every board shape, as plain strokes (polylines, circles,
 * arcs) in board coordinates. The renderer turns strokes into hand-drawn
 * paths with rough.js and animates the pen along them in order.
 */

export type Pt = [number, number];
export type Stroke =
  | { kind: "line"; pts: Pt[]; color?: string; width?: number; smooth?: boolean }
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

export const CHALK = "#f4f1e6";
export const YELLOW = "#f6d565";
export const BLUE = "#a3d2ee";
export const PINK = "#f5aaa2";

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

/** "V_th" on a drawing is a V with a small "th" below. Names like max_iter stay as they are. */
export function subscripts(text: string): { text: string; sub?: true }[] {
  const out: { text: string; sub?: true }[] = [];
  let at = 0;
  for (const m of text.matchAll(/(?<![\p{L}\d_])(\p{L}{1,2})_(?:\{([^{}]{1,8})\}|([\p{L}\d]{1,6})(?![\p{L}\d_]))/gu)) {
    out.push({ text: text.slice(at, m.index) + m[1] }, { text: m[2] ?? m[3], sub: true });
    at = m.index + m[0].length;
  }
  if (at < text.length || out.length === 0) out.push({ text: text.slice(at) });
  return out;
}

type Elem = { kind: "R" | "C" | "L" | "V" | "I" | "SW" | "wire"; label: string; across?: boolean };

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
        // + near q, − near p: the current leaves at the top.
        strokes.push({ kind: "line", pts: [at(len / 2 + 12, -6), at(len / 2 + 12, 6)] });
        strokes.push({ kind: "line", pts: [at(len / 2 + 6, 0), at(len / 2 + 18, 0)] });
        strokes.push({ kind: "line", pts: [at(len / 2 - 12, -6), at(len / 2 - 12, 6)] });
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

  if (others.some((e) => e.across)) {
    // Left to right: along the top wire, or across from the top wire to the bottom one. Neighbours across are in parallel.
    const widths = others.map((e, i): number => (!e.across ? 1 : i > 0 && !others[i - 1].across ? 0 : 0.8));
    const unit = (x1 - 60 - x0) / widths.reduce((a, b) => a + b, 0);
    let x = x0;
    others.forEach((e, i) => {
      const next = x + widths[i] * unit;
      if (!e.across) {
        strokes.push(...element(e, [x, y0], [next, y0]));
        if (e.label) labels.push({ x: (x + next) / 2, y: y0 - 30, text: e.label, anchor: "middle", color: YELLOW });
      } else {
        if (next > x) strokes.push({ kind: "line", pts: [[x, y0], [next, y0]] });
        strokes.push(...element(e, [next, y0], [next, y1]));
        if (e.label) labels.push({ x: next + 20, y: (y0 + y1) / 2 + 8, text: e.label, color: YELLOW });
      }
      x = next;
    });
    if (!others.at(-1)!.across) strokes.push({ kind: "line", pts: [[x, y0], [x, y1]] });
    strokes.push({ kind: "line", pts: [[x0, y1], [x, y1]] });
  } else if (d.layout === "parallel") {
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

/**
 * Forces on a body that stands on a slope. The normal force is at right angles
 * to the slope, friction and pulls run along it, and weight stays straight down.
 * When the model already tilted the normal force, its angles are used as given.
 */
export function tilt(forces: { label: string; angle_deg: number }[], slope = 0): { forces: { label: string; angle_deg: number }[]; tilt: number } {
  if (!slope) return { forces, tilt: 0 };
  const turn = (a: number) => ((a % 360) + 360) % 360;
  const up = forces.map((f) => turn(f.angle_deg)).find((a) => a > 10 && a < 170 && Math.abs(Math.abs(a - 90) - Math.abs(slope)) < 6);
  if (up !== undefined) return { forces, tilt: up - 90 };
  // Downhill to the right, so that friction drawn to the left holds the body back.
  const t = -Math.abs(slope);
  return { forces: forces.map((f) => ([0, 90, 180].includes(turn(f.angle_deg)) ? { ...f, angle_deg: f.angle_deg + t } : f)), tilt: t };
}

function freeBody(d: Extract<Draw, { shape: "free_body" }>, r: Rect): Geometry {
  const cx = r.x + r.w / 2;
  const cy = r.y + r.h / 2;
  const bw = 120;
  const bh = 90;
  const { forces, tilt: lean } = tilt(d.forces, d.slope_deg);
  const l = deg(lean);
  const at = (x: number, y: number): Pt => [cx + x * Math.cos(l) + y * Math.sin(l), cy - x * Math.sin(l) + y * Math.cos(l)];
  const [w, h] = [bw / 2, bh / 2];
  const strokes: Stroke[] = lean
    ? [
        { kind: "line", pts: [at(-w, -h), at(w, -h), at(w, h), at(-w, h), at(-w, -h)] },
        { kind: "line", pts: [at(-w - 55, h), at(w + 55, h)] },
      ]
    : [{ kind: "rect", x: cx - w, y: cy - h, w: bw, h: bh }];
  const labels: Label[] = [{ x: cx, y: cy + 9, text: d.body, anchor: "middle", size: 24 }];
  for (const f of forces) {
    const a = deg(f.angle_deg);
    const dx = Math.cos(a);
    const dy = -Math.sin(a);
    // Start at the box edge in that direction.
    const own = a - l;
    const t = Math.min(Math.abs(w / (Math.cos(own) || 1e-9)), Math.abs(h / (Math.sin(own) || 1e-9)));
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

export interface Curve {
  pts: { x: number; y: number | null }[];
  label?: string;
}
/** What the server works out for a plot, so the browser needs no maths engine. */
export interface PlotData {
  curves?: Curve[];
  marks?: { x: number; y: number; label?: string }[];
  tangent?: { x: number; y: number; slope: number } | null;
}

/** Round tick positions, about `n` of them. */
export function ticks(a: number, b: number, n = 5): number[] {
  const raw = (b - a) / n;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((k) => k * mag).find((k) => k >= raw * 0.999) ?? raw;
  const out: number[] = [];
  for (let v = Math.ceil(a / step) * step; v <= b + step * 1e-6; v += step) out.push(Math.abs(v) < step * 1e-6 ? 0 : Number(v.toPrecision(10)));
  return out;
}
const num = (v: number) => (Math.abs(v) >= 1e4 || (v !== 0 && Math.abs(v) < 1e-3) ? v.toExponential(0) : String(Number(v.toPrecision(3)))).replace("-", "−");

const CURVE_COLORS = [YELLOW, BLUE, PINK, "#b8e0a4"];

function plot(d: Extract<Draw, { shape: "plot" }> & PlotData, r: Rect): Geometry {
  const pad = 40;
  const strokes: Stroke[] = [];
  const labels: Label[] = [];
  const curves = d.curves ?? [];
  const data = d.data ?? [];
  const marks = d.marks ?? [];
  const xs = data.map((p) => p[0]);
  const xa = Math.min(d.domain[0], ...(curves.length ? [] : xs));
  const xb = Math.max(d.domain[1], ...(curves.length ? [] : xs));
  // Ignore the far tails of steep curves when choosing the height.
  const seen = curves.flatMap((c) => c.pts.map((p) => p.y)).filter((y): y is number => y !== null && Number.isFinite(y)).sort((a, b) => a - b);
  const core = seen.length > 20 ? seen.slice(Math.floor(seen.length * 0.02), Math.ceil(seen.length * 0.98)) : seen;
  const ys = [...core, ...data.map((p) => p[1]), ...marks.map((m) => m.y)];
  let ya = Math.min(0, ...ys);
  let yb = Math.max(0, ...ys);
  if (!Number.isFinite(ya) || !Number.isFinite(yb) || ya === yb) [ya, yb] = [-1, 1];
  const top = r.y + pad + (d.label || curves.some((c) => c.label) ? 14 : 0);
  const X = (x: number) => r.x + pad + ((x - xa) / (xb - xa)) * (r.w - 2 * pad);
  const Y = (y: number) => r.y + r.h - pad - ((y - ya) / (yb - ya)) * (r.y + r.h - pad - top);
  const x0 = Math.min(Math.max(0, xa), xb);
  strokes.push(...arrow([r.x + pad - 10, Y(0)], [r.x + r.w - pad + 16, Y(0)], CHALK, 10));
  strokes.push(...arrow([X(x0), r.y + r.h - pad + 10], [X(x0), top - 14], CHALK, 10));
  for (const v of ticks(xa, xb)) {
    if (Math.abs(X(v) - X(x0)) < 12) continue;
    strokes.push({ kind: "line", pts: [[X(v), Y(0) - 5], [X(v), Y(0) + 5]] });
    labels.push({ x: X(v), y: Y(0) + 24, text: num(v), size: 16, anchor: "middle" });
  }
  for (const v of ticks(ya, yb, 4)) {
    if (Math.abs(Y(v) - Y(0)) < 12) continue;
    strokes.push({ kind: "line", pts: [[X(x0) - 5, Y(v)], [X(x0) + 5, Y(v)]] });
    labels.push({ x: X(x0) - 10, y: Y(v) + 6, text: num(v), size: 16, anchor: "end" });
  }
  const inY = (y: number) => y >= ya - (yb - ya) * 0.04 && y <= yb + (yb - ya) * 0.04;
  curves.forEach((c, k) => {
    // Draw the curve as runs of points that are on the plot.
    let run: Pt[] = [];
    const flush = () => {
      if (run.length > 1) strokes.push({ kind: "line", pts: run, color: CURVE_COLORS[k % 4], width: 3, smooth: true });
      run = [];
    };
    for (const p of c.pts) {
      if (p.y === null || !inY(p.y)) flush();
      else run.push([X(p.x), Y(p.y)]);
    }
    flush();
  });
  if (d.shade && curves[0]) {
    const [a, b] = d.shade;
    const under = curves[0].pts.filter((p): p is { x: number; y: number } => p.y !== null && p.x >= a && p.x <= b);
    const n = Math.min(14, Math.max(4, Math.round((X(b) - X(a)) / 14)));
    for (let i = 0; i <= n; i++) {
      const p = under[Math.round((i * (under.length - 1)) / n)];
      if (p) strokes.push({ kind: "line", pts: [[X(p.x), Y(0)], [X(p.x), Y(Math.min(yb, Math.max(ya, p.y)))]], color: BLUE, width: 1.8 });
    }
  }
  data.forEach(([x, y, c]) => {
    if (c === undefined || c === 0) strokes.push({ kind: "circle", c: [X(x), Y(y)], d: 11, color: BLUE });
    else {
      strokes.push({ kind: "line", pts: [[X(x) - 6, Y(y) - 6], [X(x) + 6, Y(y) + 6]], color: PINK });
      strokes.push({ kind: "line", pts: [[X(x) + 6, Y(y) - 6], [X(x) - 6, Y(y) + 6]], color: PINK });
    }
  });
  if (d.tangent) {
    const { x, y, slope } = d.tangent;
    const reach = (xb - xa) * 0.2;
    strokes.push({ kind: "line", pts: [[X(x - reach), Y(y - slope * reach)], [X(x + reach), Y(y + slope * reach)]], color: PINK, width: 3 });
  }
  marks.forEach((m) => {
    strokes.push({ kind: "circle", c: [X(m.x), Y(m.y)], d: 12, color: PINK });
    if (m.label) labels.push({ x: X(m.x) + 12, y: Y(m.y) - 12, text: m.label, color: PINK, size: 20 });
  });
  const named = curves.map((c, k) => ({ text: c.label, color: CURVE_COLORS[k % 4] })).filter((c) => c.text);
  if (named.length > 1) named.forEach((c, i) => labels.push({ x: r.x + r.w - pad, y: r.y + 22 + i * 24, text: c.text!, anchor: "end", color: c.color, size: 20 }));
  else if (d.label ?? named[0]?.text) labels.push({ x: r.x + r.w - pad, y: r.y + 24, text: (d.label ?? named[0].text)!, anchor: "end", color: YELLOW, size: 22 });
  return { strokes, labels };
}

/** A neural network: layers of neurons, fully connected. Wide layers are cut short with dots. */
function network(d: Extract<Draw, { shape: "network" }>, r: Rect): Geometry {
  const strokes: Stroke[] = [];
  const labels: Label[] = [];
  const max = 5;
  const n = d.layers.length;
  const dia = 36;
  const top = r.y + 8;
  const h = r.h - 56;
  const at = d.layers.map((count, l) => {
    const shown = Math.min(count, max);
    const x = r.x + 60 + (l * (r.w - 120)) / (n - 1);
    const gap = Math.min(58, h / max);
    return Array.from({ length: shown }, (_, i): Pt => [x, top + h / 2 + (i - (shown - 1) / 2) * gap]);
  });
  // Neurons layer by layer, then the connections, as people draw them.
  at.forEach((layer, l) => {
    layer.forEach((c, i) => {
      const cut = d.layers[l] > max && i === max - 2;
      if (cut) labels.push({ x: c[0], y: c[1] + 6, text: "...", anchor: "middle", size: 26 });
      else strokes.push({ kind: "circle", c, d: dia, color: l === 0 ? BLUE : l === n - 1 ? YELLOW : CHALK });
    });
    const name = d.labels?.[l] ?? (l === 0 ? "input" : l === n - 1 ? "output" : "hidden");
    labels.push({ x: layer[0][0], y: r.y + r.h - 24, text: name, anchor: "middle", size: 21 });
    labels.push({ x: layer[0][0], y: r.y + r.h - 2, text: String(d.layers[l]), anchor: "middle", size: 18, color: YELLOW });
  });
  const real = (l: number) => at[l].filter((_, i) => !(d.layers[l] > max && i === max - 2));
  for (let l = 0; l < n - 1; l++)
    for (const a of real(l))
      for (const b of real(l + 1)) {
        const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
        const [ux, uy] = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
        const g = dia / 2 + 2;
        strokes.push({ kind: "line", pts: [[a[0] + ux * g, a[1] + uy * g], [b[0] - ux * g, b[1] - uy * g]], width: 1.3 });
      }
  return { strokes, labels };
}

/** Bar chart: distributions, class counts, softmax outputs. */
function bars(d: Extract<Draw, { shape: "bars" }>, r: Rect): Geometry {
  const strokes: Stroke[] = [];
  const labels: Label[] = [];
  const n = Math.min(d.labels.length, d.values.length);
  const vals = d.values.slice(0, n);
  const hi = Math.max(0, ...vals);
  const lo = Math.min(0, ...vals);
  const top = r.y + 58;
  const bottom = r.y + r.h - 34;
  const Y = (v: number) => bottom - ((v - lo) / (hi - lo || 1)) * (bottom - top);
  const slot = (r.w - 50) / n;
  strokes.push({ kind: "line", pts: [[r.x + 24, top - 10], [r.x + 24, bottom + 4]] });
  strokes.push({ kind: "line", pts: [[r.x + 20, Y(0)], [r.x + r.w - 10, Y(0)]] });
  for (let i = 0; i < n; i++) {
    const w = Math.min(64, slot * 0.62);
    const x = r.x + 34 + slot * (i + 0.5) - w / 2;
    const [a, b] = [Y(Math.max(0, vals[i])), Y(Math.min(0, vals[i]))];
    if (b - a > 2) strokes.push({ kind: "rect", x, y: a, w, h: b - a, color: YELLOW });
    labels.push({ x: x + w / 2, y: a - 8, text: num(vals[i]), anchor: "middle", size: 20, color: YELLOW });
    labels.push({ x: x + w / 2, y: bottom + 26, text: d.labels[i], anchor: "middle", size: d.labels[i].length > 8 ? 16 : 20 });
  }
  if (d.label) labels.push({ x: r.x + r.w / 2, y: r.y + 22, text: d.label, anchor: "middle", size: 22 });
  return { strokes, labels };
}

/** Probability or decision tree, left to right. */
function tree(d: Extract<Draw, { shape: "tree" }>, r: Rect): Geometry {
  const strokes: Stroke[] = [];
  const labels: Label[] = [];
  const deep = d.branches.some((b) => b.children?.length);
  const leaves = d.branches.reduce((s, b) => s + Math.max(1, b.children?.length ?? 0), 0);
  const row = r.h / leaves;
  const X = deep ? [r.x + 70, r.x + r.w * 0.5, r.x + r.w - 90] : [r.x + 80, r.x + r.w * 0.72];
  const root: Pt = [X[0], r.y + r.h / 2];
  labels.push({ x: root[0] - 10, y: root[1] + 8, text: d.root, anchor: "middle", size: d.root.length > 10 ? 18 : 22 });
  const link = (a: Pt, b: Pt, p?: string) => {
    strokes.push({ kind: "line", pts: [a, b] });
    if (p) labels.push({ x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2 - 9, text: p, anchor: "middle", size: 19, color: YELLOW });
  };
  let y = r.y;
  for (const b of d.branches) {
    const kids = b.children ?? [];
    const span = Math.max(1, kids.length) * row;
    const at: Pt = [X[1], y + span / 2];
    link([root[0] + 34, root[1]], [at[0] - 40, at[1]], b.p);
    labels.push({ x: at[0], y: at[1] + 8, text: b.label, anchor: "middle", size: b.label.length > 9 ? 18 : 22 });
    kids.forEach((k, i) => {
      const c: Pt = [X[2], y + row * (i + 0.5)];
      link([at[0] + 40, at[1]], [c[0] - 42, c[1]], k.p);
      labels.push({ x: c[0], y: c[1] + 8, text: k.label, anchor: "middle", size: k.label.length > 9 ? 18 : 22 });
    });
    y += span;
  }
  return { strokes, labels };
}

/** Vectors from the origin, on axes with equal scales. */
function vectors(d: Extract<Draw, { shape: "vectors" }>, r: Rect): Geometry {
  const strokes: Stroke[] = [];
  const labels: Label[] = [];
  const reach = Math.max(1, ...d.vectors.flatMap((v) => [Math.abs(v.x), Math.abs(v.y)]));
  const neg = (k: "x" | "y") => d.vectors.some((v) => v[k] < 0);
  const cx = r.x + (neg("x") ? r.w / 2 : 50);
  const cy = r.y + (neg("y") ? r.h / 2 : r.h - 40);
  const unit = Math.min((neg("x") ? r.w / 2 : r.w - 50) - 46, (neg("y") ? r.h / 2 : r.h - 40) - 34) / reach;
  strokes.push(...arrow([neg("x") ? r.x + 8 : cx - 10, cy], [r.x + r.w - 10, cy], CHALK, 10));
  strokes.push(...arrow([cx, neg("y") ? r.y + r.h - 6 : cy + 10], [cx, r.y + 8], CHALK, 10));
  for (const v of ticks(0, reach, 4)) {
    if (!v) continue;
    strokes.push({ kind: "line", pts: [[cx + v * unit, cy - 5], [cx + v * unit, cy + 5]] });
    strokes.push({ kind: "line", pts: [[cx - 5, cy - v * unit], [cx + 5, cy - v * unit]] });
    labels.push({ x: cx + v * unit, y: cy + 24, text: num(v), anchor: "middle", size: 16 });
    labels.push({ x: cx - 10, y: cy - v * unit + 6, text: num(v), anchor: "end", size: 16 });
  }
  d.vectors.forEach((v, i) => {
    const color = CURVE_COLORS[i % 4];
    const end: Pt = [cx + v.x * unit, cy - v.y * unit];
    if (Math.hypot(v.x, v.y) > 1e-9) strokes.push(...arrow([cx, cy], end, color, 14));
    labels.push({ x: end[0] + (v.x < 0 ? -10 : 10), y: end[1] - 8, text: v.label ?? `(${num(v.x)}, ${num(v.y)})`, anchor: v.x < 0 ? "end" : "start", color, size: 22 });
  });
  return { strokes, labels };
}

export type BoardDraw = Draw & PlotData;

/** Geometry for one draw event in its slot. Text and math are handled by the renderer. */
export function geometry(d: BoardDraw, r: Rect): Geometry {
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
    case "graph":
      return graph(d, r);
    case "plot":
      return plot(d, r);
    case "network":
      return network(d, r);
    case "bars":
      return bars(d, r);
    case "tree":
      return tree(d, r);
    case "vectors":
      return vectors(d, r);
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
