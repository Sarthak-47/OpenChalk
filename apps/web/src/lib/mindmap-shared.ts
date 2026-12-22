import type { Citation } from "./rag";

export interface MapLeaf {
  label: string;
  detail: string;
  citation: Citation | null;
}
export interface MapBranch {
  label: string;
  children: MapLeaf[];
}
export interface MindMap {
  generatedAt: string;
  branches: MapBranch[];
}

/* ---------- where everything goes ---------- */

export const MAP_W = 1240;
const ROW = 62;
const GAP = 30;
export const SIZES = { centre: 220, branch: 176, leaf: 254, h: 54 };

export interface Placed {
  key: string;
  label: string;
  x: number;
  y: number;
  w: number;
  kind: "branch" | "leaf";
  side: -1 | 1;
  leaf?: MapLeaf;
}
export interface MapLayout {
  h: number;
  nodes: Placed[];
  /** Curves from parent edge to child edge. */
  links: string[];
}

const rowsOf = (b: MapBranch) => Math.max(1, b.children.length);
const heightOf = (bs: MapBranch[]) => bs.reduce((n, b) => n + rowsOf(b) * ROW, 0) + Math.max(0, bs.length - 1) * GAP;
const curve = (x1: number, y1: number, x2: number, y2: number) => `M${x1} ${y1}C${(x1 + x2) / 2} ${y1} ${(x1 + x2) / 2} ${y2} ${x2} ${y2}`;

/** Branches go to whichever side is shorter, right side first. */
export function layoutMindMap(map: MindMap): MapLayout {
  const right: MapBranch[] = [];
  const left: MapBranch[] = [];
  for (const b of map.branches) (heightOf(right) <= heightOf(left) ? right : left).push(b);
  const h = Math.max(heightOf(right), heightOf(left), 160) + 20;
  const mid = MAP_W / 2;
  const nodes: Placed[] = [];
  const links: string[] = [];
  for (const [side, branches] of [[1, right], [-1, left]] as const) {
    let y = (h - heightOf(branches)) / 2;
    branches.forEach((b) => {
      const by = y + (rowsOf(b) * ROW) / 2;
      const bx = mid + side * (SIZES.centre / 2 + 50);
      const key = `${side}-${nodes.length}`;
      nodes.push({ key, label: b.label, kind: "branch", side, w: SIZES.branch, x: side === 1 ? bx : bx - SIZES.branch, y: by });
      links.push(curve(mid + side * (SIZES.centre / 2), h / 2, bx, by));
      const lx = bx + side * (SIZES.branch + 30);
      b.children.forEach((leaf, i) => {
        const ly = y + (i + 0.5) * ROW;
        nodes.push({ key: `${key}-${i}`, label: leaf.label, kind: "leaf", side, w: SIZES.leaf, x: side === 1 ? lx : lx - SIZES.leaf, y: ly, leaf });
        links.push(curve(bx + side * SIZES.branch, by, lx, ly));
      });
      y += rowsOf(b) * ROW + GAP;
    });
  }
  return { h, nodes, links };
}
