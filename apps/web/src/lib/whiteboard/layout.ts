import type { Draw } from "./events";
import { graphHeight } from "./graph";
import { visibleLength } from "./written";

/**
 * Where things go on the board. The board is a 1280×720 virtual canvas laid
 * out like a lecturer's: a title across the top, working down the left
 * column, diagrams on the right. When it is full, it starts a fresh page and
 * writes the title again; earlier pages are kept.
 */

export const BOARD_W = 1280;
export const BOARD_H = 720;
const M = 32;
export const COL_W = (BOARD_W - 3 * M) / 2;
const GAP = 16;

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

type Size = { w: number; h: number; inline?: boolean };

const lines = (text: string, perLine: number) => Math.max(1, Math.ceil(text.length / perLine));

/** The space an item needs. Written items are measured in the browser instead. */
export function sizeOf(d: Draw): Size {
  switch (d.shape) {
    case "heading":
      return { w: Math.min(BOARD_W - 2 * M, 30 + d.text.length * 23), h: 66 };
    case "math":
      return { w: Math.min(COL_W, 40 + visibleLength(d.latex) * 24), h: /\\frac|\\sum|\\int|\\prod/.test(d.latex) ? 100 : 62 };
    case "answer":
      return { w: Math.min(COL_W, 90 + visibleLength(d.latex) * 24), h: 110 };
    case "matrix":
      return { w: Math.min(COL_W, 90 + Math.max(...d.rows.map((r) => r.join("").length + r.length * 2)) * 24), h: 30 + d.rows.length * 50 };
    case "table":
      return { w: COL_W, h: 40 + (d.rows.length + 1) * 48 };
    case "text":
      return { w: Math.min(COL_W, 20 + d.text.length * 17), h: 46 * lines(d.text, 36) };
    case "list":
      return { w: COL_W, h: 46 * ((d.title ? 1 : 0) + d.items.reduce((n, x) => n + lines(x, 36), 0)) };
    case "step":
      return { w: COL_W, h: 46 * lines(d.text, 34) + (d.latex ? 70 : 0) };
    case "box":
    case "circle":
      return { w: Math.min(260, 70 + d.label.length * 13), h: 96, inline: true };
    case "plot":
      return { w: 540, h: 320 };
    case "bars":
      return { w: Math.min(COL_W, 120 + d.labels.length * 90), h: 270 };
    case "network":
      return { w: COL_W, h: 320 };
    case "tree":
      return { w: COL_W, h: 320 };
    case "vectors":
      return { w: 420, h: 340 };
    case "circuit":
      return { w: d.layout === "parallel" || d.elements.some((e) => e.across) ? Math.min(COL_W, 180 + d.elements.length * 120) : 500, h: 300 };
    case "free_body":
      return { w: 420, h: 330 };
    case "beam":
      return { w: COL_W, h: 250 };
    case "code":
      return { w: COL_W, h: 24 + d.code.split("\n").length * 32 };
    case "graph":
      return { w: COL_W, h: graphHeight(d) };
    case "flow":
      return { w: Math.min(BOARD_W - 2 * M, d.nodes.length * 190), h: 116 };
    case "arrow":
      return { w: 0, h: 0 };
  }
}

const DIAGRAMS = new Set<Draw["shape"]>(["plot", "bars", "network", "tree", "vectors", "circuit", "free_body", "beam", "graph"]);

export class BoardLayout {
  private cols = [M, M];
  /** The column being written in. Diagrams do not move it. */
  private col = 0;
  /** Last inline item (box/circle) for placing the next one beside it. */
  private row: Rect | null = null;
  page = 0;

  reset(): void {
    this.cols = [M, M];
    this.col = 0;
    this.row = null;
    this.page++;
  }

  private colX(c: number) {
    return M + c * (COL_W + M);
  }

  /** Returns the slot, and whether a new page had to be started. */
  place(d: Draw, measured?: { w: number; h: number }): { rect: Rect; newPage: boolean } {
    const size: Size = measured ?? sizeOf(d);
    if (d.shape === "arrow") return { rect: { x: 0, y: 0, w: 0, h: 0 }, newPage: false };
    const fits = (y: number) => y + size.h <= BOARD_H - M;

    // Boxes and circles sit side by side in a row (concept maps, flows).
    if (size.inline && this.row) {
      const x = this.row.x + this.row.w + 70;
      if (x + size.w <= this.colX(this.col) + COL_W) {
        this.row = { x, y: this.row.y, w: size.w, h: size.h };
        return { rect: this.row, newPage: false };
      }
    }

    let newPage = false;
    let rect: Rect;
    if (d.shape === "heading" || size.w > COL_W) {
      let y = Math.max(...this.cols);
      // A new title in the middle of a board gets a board of its own.
      if (!fits(y) || (d.shape === "heading" && y > M + BOARD_H * 0.35)) {
        this.reset();
        newPage = true;
        y = M;
      }
      rect = { x: d.shape === "heading" ? M : (BOARD_W - size.w) / 2, y, w: size.w, h: size.h };
      this.cols = [y + size.h + GAP, y + size.h + GAP];
      this.col = 0;
    } else {
      let c = this.col;
      if (DIAGRAMS.has(d.shape)) c = fits(this.cols[1]) ? 1 : 0;
      else if (!fits(this.cols[c]) && c === 0) c = 1;
      if (!fits(this.cols[c])) {
        this.reset();
        newPage = true;
        c = DIAGRAMS.has(d.shape) ? 1 : 0;
      }
      if (!DIAGRAMS.has(d.shape)) this.col = c;
      rect = { x: this.colX(c), y: this.cols[c], w: size.w, h: size.h };
      this.cols[c] += size.h + GAP;
    }
    this.row = size.inline ? rect : null;
    return { rect, newPage };
  }
}
