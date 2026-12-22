/** Fractions of the picture's width and height, 0 to 1. */
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Occlusion {
  image: string;
  boxes: Box[];
  /** Which box this card asks about. */
  target: number;
}

/** A box from two corners in any order, kept inside the picture. */
export function boxFrom(a: { x: number; y: number }, b: { x: number; y: number }): Box {
  const clamp = (n: number) => Math.min(1, Math.max(0, n));
  const [x1, x2] = [clamp(a.x), clamp(b.x)].sort((p, q) => p - q);
  const [y1, y2] = [clamp(a.y), clamp(b.y)].sort((p, q) => p - q);
  return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
}

/** Too small to be meant: a tap or a slip. */
export const tooSmall = (b: Box) => b.w < 0.015 || b.h < 0.015;
