import type { Draw } from "./events";
import type { Rect } from "./layout";

/**
 * The student's own chalk. Circles, underlines and crossings-out are worked
 * out from where they are; anything else is handwriting for the vision model.
 */

export type Pt = [number, number];
export interface InkStroke {
  pts: Pt[];
  /** Already shown to the tutor. */
  sent?: boolean;
}
export interface OnBoard {
  id?: string;
  what: string;
  rect: Rect;
}
export interface InkReading {
  /** For example: circled "V = I R". */
  marks: string[];
  writing: Pt[][];
  /** What the handwriting is next to, if anything. */
  near: string | null;
}

/** What a drawn item says, in a few words. */
export function describeDraw(d: Draw): string {
  const what =
    d.shape === "math" ? d.latex
    : d.shape === "text" ? d.text
    : d.shape === "circuit" ? `circuit with ${d.elements.map((e) => e.label || e.kind).join(", ")}`
    : d.shape === "code" ? `code: ${d.code.split("\n")[0]}`
    : d.shape === "graph" ? `diagram: ${d.edges.map((e) => `${e.from} → ${e.to}`).join(", ")}`
    : d.shape === "flow" ? d.nodes.join(" → ")
    : d.shape === "free_body" ? `free-body diagram of ${d.body}`
    : d.shape === "beam" ? "beam diagram"
    : d.shape === "heading" ? d.text
    : d.shape === "answer" ? d.latex
    : d.shape === "step" ? [d.text, d.latex].filter(Boolean).join(": ")
    : d.shape === "list" ? [d.title, ...d.items].filter(Boolean).join("; ")
    : d.shape === "matrix" ? `${d.name ?? "matrix"} = [${d.rows.map((r) => `[${r.join(", ")}]`).join(", ")}]`
    : d.shape === "table" ? `table of ${d.headers.join(", ")}`
    : d.shape === "network" ? `neural network with layers of ${d.layers.join(", ")}`
    : d.shape === "bars" ? `bar chart: ${d.labels.map((l, i) => `${l} ${d.values[i] ?? ""}`).join(", ")}`
    : d.shape === "tree" ? `tree from ${d.root}: ${d.branches.map((b) => b.label).join(", ")}`
    : d.shape === "vectors" ? `vectors ${d.vectors.map((v) => `${v.label ?? ""}(${v.x}, ${v.y})`).join(", ")}`
    : d.shape === "plot" ? `plot of ${d.label ?? d.fn ?? d.fns?.map((f) => f.label ?? f.fn).join(", ") ?? "data"}`
    : (d.label ?? d.shape);
  return what.length > 80 ? `${what.slice(0, 79)}…` : what;
}

export function boundsOf(strokes: Pt[][]): Rect {
  const xs = strokes.flat().map((p) => p[0]);
  const ys = strokes.flat().map((p) => p[1]);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}

const overlap = (a1: number, a2: number, b1: number, b2: number) => Math.max(0, Math.min(a2, b2) - Math.max(a1, b1));
const shared = (a: Rect, b: Rect) => overlap(a.x, a.x + a.w, b.x, b.x + b.w) * overlap(a.y, a.y + a.h, b.y, b.y + b.h);

function readStroke(pts: Pt[], items: OnBoard[]): string[] | null {
  const b = boundsOf([pts]);
  const diag = Math.hypot(b.w, b.h);
  const [s, e] = [pts[0], pts[pts.length - 1]];
  const closed = pts.length > 6 && Math.hypot(s[0] - e[0], s[1] - e[1]) < 0.35 * diag;
  if (closed && Math.min(b.w, b.h) > 24) {
    const inside = items.filter((i) => shared(b, i.rect) > 0.6 * i.rect.w * i.rect.h);
    if (inside.length) return inside.map((i) => `circled "${i.what}"`);
    const part = items.find((i) => shared(b, i.rect) > 0.6 * b.w * b.h);
    if (part) return [`circled part of "${part.what}"`];
    // A loose loop, too big to be a letter, means whatever it covers most.
    const best = b.w > 90 ? [...items].sort((p, q) => shared(b, q.rect) - shared(b, p.rect))[0] : undefined;
    return best && shared(b, best.rect) > 0.2 * b.w * b.h ? [`circled part of "${best.what}"`] : null;
  }
  if (b.w > 40 && b.h < Math.max(14, b.w * 0.2)) {
    const mid = b.y + b.h / 2;
    for (const i of items) {
      const along = overlap(b.x, b.x + b.w, i.rect.x, i.rect.x + i.rect.w);
      if (along < 0.7 * b.w) continue;
      const bottom = i.rect.y + i.rect.h;
      if (mid > bottom - 0.28 * i.rect.h && mid < bottom + 26) return [`underlined ${along < 0.6 * i.rect.w ? "part of " : ""}"${i.what}"`];
      if (mid > i.rect.y + 0.25 * i.rect.h && mid < bottom && along > 0.5 * i.rect.w) return [`crossed out "${i.what}"`];
    }
  }
  return null;
}

export function readInk(strokes: Pt[][], items: OnBoard[]): InkReading {
  const marks: string[] = [];
  const writing: Pt[][] = [];
  for (const pts of strokes) {
    const m = readStroke(pts, items);
    if (m) marks.push(...m);
    else writing.push(pts);
  }
  let near: string | null = null;
  if (writing.length) {
    const b = boundsOf(writing);
    const gap = (r: Rect) => Math.hypot(Math.max(0, r.x - b.x - b.w, b.x - r.x - r.w), Math.max(0, r.y - b.y - b.h, b.y - r.y - r.h));
    const closest = [...items].sort((p, q) => gap(p.rect) - gap(q.rect))[0];
    if (closest && gap(closest.rect) < 90) near = closest.what;
  }
  return { marks: [...new Set(marks)], writing, near };
}

/** The message the tutor gets: what is on the board, then what the student said. */
export function inkMessage(r: Pick<InkReading, "marks" | "near">, written: string, said: string): string {
  const parts = [...r.marks];
  if (written) parts.push(`wrote${r.near ? ` next to "${r.near}"` : ""}: ${written}`);
  const board = parts.length ? `On the board, I (the student) ${parts.join(", and ")}.` : "";
  const ask = said || (written ? "" : "Can you explain this part?");
  return [board, ask].filter(Boolean).join("\n");
}
