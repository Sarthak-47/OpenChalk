import type { Draw } from "./events";

/**
 * Where things go on the board. The board is a 1280×720 virtual canvas with
 * two columns, written top to bottom like a teacher would; diagrams can span
 * both columns. When the board is full, it starts a fresh page.
 */

export const BOARD_W = 1280;
export const BOARD_H = 720;
const M = 32;
const COL_W = (BOARD_W - 3 * M) / 2;
const GAP = 18;

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export function sizeOf(d: Draw): { w: number; h: number; inline?: boolean } {
  switch (d.shape) {
    case "math":
      return { w: Math.min(COL_W, 60 + d.latex.length * 17), h: 76 };
    case "text": {
      const natural = 30 + d.text.length * 17;
      return { w: Math.min(COL_W, natural), h: 50 * Math.ceil(natural / COL_W) + 4 };
    }
    case "box":
    case "circle":
      return { w: Math.min(260, 70 + d.label.length * 13), h: 96, inline: true };
    case "plot":
      return { w: 520, h: 300 };
    case "circuit":
      return { w: d.layout === "parallel" ? Math.min(COL_W, 180 + d.elements.length * 120) : 500, h: 300 };
    case "free_body":
      return { w: 420, h: 330 };
    case "beam":
      return { w: COL_W, h: 250 };
    case "flow":
      return { w: Math.min(BOARD_W - 2 * M, d.nodes.length * 190), h: 116 };
    case "arrow":
      return { w: 0, h: 0 };
  }
}

export class BoardLayout {
  private cols = [M, M];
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
  place(d: Draw): { rect: Rect; newPage: boolean } {
    const size = sizeOf(d);
    if (d.shape === "arrow") return { rect: { x: 0, y: 0, w: 0, h: 0 }, newPage: false };

    // Boxes and circles sit side by side in a row (concept maps, flows).
    if (size.inline && this.row && !d.region) {
      const x = this.row.x + this.row.w + 70;
      const limit = this.colX(this.col) + COL_W;
      if (x + size.w <= limit) {
        this.row = { x, y: this.row.y, w: size.w, h: size.h };
        return { rect: this.row, newPage: false };
      }
    }

    const wide = size.w > COL_W || d.region === "center" || d.region === "top" || d.region === "bottom";
    let newPage = false;
    const fits = (c: number) => this.cols[c] + size.h <= BOARD_H - M;

    let rect: Rect;
    if (wide) {
      let y = Math.max(...this.cols);
      if (y + size.h > BOARD_H - M) {
        this.reset();
        newPage = true;
        y = M;
      }
      rect = { x: (BOARD_W - size.w) / 2, y, w: size.w, h: size.h };
      this.cols = [y + size.h + GAP, y + size.h + GAP];
      this.col = 0;
    } else {
      if (d.region === "left") this.col = 0;
      else if (d.region === "right") this.col = 1;
      if (!fits(this.col)) this.col = this.col === 0 && fits(1) ? 1 : this.col;
      if (!fits(this.col)) {
        this.reset();
        newPage = true;
      }
      rect = { x: this.colX(this.col), y: this.cols[this.col], w: size.w, h: size.h };
      this.cols[this.col] += size.h + GAP;
    }
    this.row = size.inline ? rect : null;
    return { rect, newPage };
  }
}
