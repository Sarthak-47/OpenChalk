/**
 * How a pen would write a glyph. Takes the filled shape of a character as a
 * bitmap, thins it to its centre line, and walks that line as a person would:
 * from the top or left, carrying straight on through crossings, dots last.
 * Works for any font and script, so maths symbols need no special data.
 */

export type P = [number, number];

export interface Skeleton {
  /** Pen strokes in writing order, in bitmap pixels. */
  strokes: P[][];
  /** The thickest part of the glyph, in pixels. */
  thickness: number;
}

/** Zhang-Suen thinning, in place. `px` has a one pixel empty border. */
function thin(px: Uint8Array, w: number, h: number) {
  const drop: number[] = [];
  for (let changed = true; changed; ) {
    changed = false;
    for (let pass = 0; pass < 2; pass++) {
      drop.length = 0;
      for (let y = 1; y < h - 1; y++) {
        for (let x = 1; x < w - 1; x++) {
          const i = y * w + x;
          if (!px[i]) continue;
          const n = [px[i - w], px[i - w + 1], px[i + 1], px[i + w + 1], px[i + w], px[i + w - 1], px[i - 1], px[i - w - 1]];
          let on = 0;
          let turns = 0;
          for (let k = 0; k < 8; k++) {
            on += n[k];
            if (!n[k] && n[(k + 1) % 8]) turns++;
          }
          if (on < 2 || on > 6 || turns !== 1) continue;
          const [up, , right, , down, , left] = n;
          if (pass === 0 ? up * right * down || right * down * left : up * right * left || up * down * left) continue;
          drop.push(i);
        }
      }
      for (const i of drop) px[i] = 0;
      if (drop.length) changed = true;
    }
  }
}

/** Twice the largest distance from a filled pixel to the edge. */
function thicknessOf(px: Uint8Array, w: number, h: number): number {
  const d = new Float32Array(w * h);
  let max = 0;
  const D = Math.SQRT2;
  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      if (px[i]) d[i] = Math.min(d[i - 1] + 1, d[i - w] + 1, d[i - w - 1] + D, d[i - w + 1] + D);
    }
  for (let y = h - 2; y > 0; y--)
    for (let x = w - 2; x > 0; x--) {
      const i = y * w + x;
      if (!px[i]) continue;
      d[i] = Math.min(d[i], d[i + 1] + 1, d[i + w] + 1, d[i + w + 1] + D, d[i + w - 1] + D);
      max = Math.max(max, d[i]);
    }
  return max * 2;
}

/** Where people start: high up, and to the left. */
const early = ([x, y]: P) => y + 0.55 * x;

const lengthOf = (s: P[]) => s.reduce((sum, p, i) => (i ? sum + Math.hypot(p[0] - s[i - 1][0], p[1] - s[i - 1][1]) : 0), 0);

function smooth(s: P[]): P[] {
  if (s.length < 5) return s;
  const out: P[] = [s[0]];
  for (let i = 2; i < s.length - 2; i += 2) {
    let x = 0;
    let y = 0;
    for (let k = -2; k <= 2; k++) {
      x += s[i + k][0];
      y += s[i + k][1];
    }
    out.push([x / 5, y / 5]);
  }
  out.push(s[s.length - 1]);
  return out;
}

export function skeletonize(bitmap: Uint8Array, w: number, h: number): Skeleton {
  const px = Uint8Array.from(bitmap, (v) => (v ? 1 : 0));
  // Keep the border empty, so neighbours never fall outside.
  for (let x = 0; x < w; x++) px[x] = px[(h - 1) * w + x] = 0;
  for (let y = 0; y < h; y++) px[y * w] = px[y * w + w - 1] = 0;
  const thickness = thicknessOf(px, w, h);
  thin(px, w, h);

  const around = (i: number) => [i - w, i - w + 1, i + 1, i + w + 1, i + w, i + w - 1, i - 1, i - w - 1].filter((k) => px[k]);
  const at = (i: number): P => [i % w, Math.floor(i / w)];
  const all: number[] = [];
  for (let i = 0; i < px.length; i++) if (px[i]) all.push(i);
  all.sort((a, b) => early(at(a)) - early(at(b)));
  const ends = all.filter((i) => around(i).length <= 1);
  // Closed shapes have no ends: begin at the top, a little to the right.
  const loops = [...all].sort((a, b) => at(a)[1] - 0.2 * at(a)[0] - (at(b)[1] - 0.2 * at(b)[0]));
  const seen = new Set<number>();
  const reach = Math.max(3, Math.ceil(thickness * 0.6));

  const walk = (from: number): P[] => {
    const path: P[] = [at(from)];
    seen.add(from);
    let cur = from;
    for (;;) {
      const [cx, cy] = at(cur);
      const back = path[Math.max(0, path.length - 7)];
      let hx = cx - back[0];
      let hy = cy - back[1];
      const len = Math.hypot(hx, hy);
      // Nothing behind us yet: a loop is written anticlockwise from the top.
      if (len < 1) [hx, hy] = [-1, 0.2];
      else [hx, hy] = [hx / len, hy / len];
      let next = -1;
      let best = -Infinity;
      for (const k of around(cur)) {
        if (seen.has(k)) continue;
        const [x, y] = at(k);
        const dot = ((x - cx) * hx + (y - cy) * hy) / Math.hypot(x - cx, y - cy);
        if (dot > best) [best, next] = [dot, k];
      }
      // A crossing: carry straight on over a line already written.
      if (next < 0 && len >= 3) {
        best = Infinity;
        for (let dy = -reach; dy <= reach; dy++)
          for (let dx = -reach; dx <= reach; dx++) {
            const d = Math.hypot(dx, dy);
            if (d < 1.5 || d > reach || (dx * hx + dy * hy) / d < 0.75) continue;
            const k = (cy + dy) * w + cx + dx;
            if (cx + dx < 0 || cx + dx >= w || !px[k] || seen.has(k)) continue;
            if (d < best) [best, next] = [d, k];
          }
      }
      if (next < 0) break;
      // Thinning leaves two-wide steps on diagonals: take both sides at once.
      const beside = around(next);
      for (const k of around(cur)) if (beside.includes(k)) seen.add(k);
      seen.add(next);
      path.push(at(next));
      cur = next;
    }
    // Close a loop, so the pen comes back to where it began.
    const [sx, sy] = path[0];
    const [ex, ey] = path[path.length - 1];
    if (path.length > 12 && Math.hypot(sx - ex, sy - ey) <= 3) path.push([sx, sy]);
    return path;
  };

  const strokes: P[][] = [];
  const dots: P[][] = [];
  for (const start of [...ends, ...loops]) {
    if (seen.has(start)) continue;
    const alone = around(start).every((k) => !seen.has(k));
    const path = walk(start);
    const len = lengthOf(path);
    const touches = !alone || around(start).length === 0 ? false : path.some(([x, y]) => around(y * w + x).some((k) => seen.has(k) && !path.some(([a, b]) => b * w + a === k)));
    if (len < thickness * 0.9) {
      // Short: either a dot, or a spur left over from thinning.
      if (alone && !touches) dots.push(path.length > 1 ? path : [path[0], [path[0][0] + 0.5, path[0][1] + 0.5]]);
      continue;
    }
    if (early(path[path.length - 1]) < early(path[0])) path.reverse();
    strokes.push(smooth(path));
  }
  return { strokes: [...strokes, ...dots], thickness };
}
