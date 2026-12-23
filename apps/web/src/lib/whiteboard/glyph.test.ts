import { describe, expect, it } from "vitest";
import { skeletonize } from "./glyph";

/** Fill a bitmap from a rule. */
function shape(inside: (x: number, y: number) => boolean, n = 80) {
  const px = new Uint8Array(n * n);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) px[y * n + x] = inside(x, y) ? 1 : 0;
  return skeletonize(px, n, n);
}
const bar = (x: number, y: number, x0: number, y0: number, x1: number, y1: number) => x >= x0 && x <= x1 && y >= y0 && y <= y1;

describe("pen strokes from a glyph", () => {
  it("writes a minus left to right in one stroke", () => {
    const { strokes, thickness } = shape((x, y) => bar(x, y, 10, 36, 70, 42));
    expect(strokes).toHaveLength(1);
    const s = strokes[0];
    expect(s[0][0]).toBeLessThan(s[s.length - 1][0]);
    expect(thickness).toBeGreaterThan(5);
    expect(thickness).toBeLessThan(10);
  });

  it("writes a plus as two straight strokes, through the crossing", () => {
    const { strokes } = shape((x, y) => bar(x, y, 10, 37, 70, 42) || bar(x, y, 37, 10, 42, 70));
    expect(strokes).toHaveLength(2);
    for (const s of strokes) {
      const [a, b] = [s[0], s[s.length - 1]];
      expect(Math.hypot(a[0] - b[0], a[1] - b[1])).toBeGreaterThan(45);
    }
  });

  it("writes an equals sign top line first", () => {
    const { strokes } = shape((x, y) => bar(x, y, 10, 25, 70, 30) || bar(x, y, 10, 48, 70, 53));
    expect(strokes).toHaveLength(2);
    expect(strokes[0][0][1]).toBeLessThan(strokes[1][0][1]);
  });

  it("writes a ring as one closed loop from the top, going left", () => {
    const { strokes } = shape((x, y) => Math.abs(Math.hypot(x - 40, y - 40) - 25) < 3);
    expect(strokes).toHaveLength(1);
    const s = strokes[0];
    expect(Math.hypot(s[0][0] - s[s.length - 1][0], s[0][1] - s[s.length - 1][1])).toBeLessThan(5);
    const quarter = s[Math.floor(s.length / 4)];
    expect(quarter[0]).toBeLessThan(40);
  });

  it("leaves the dot of an i until last", () => {
    const { strokes } = shape((x, y) => bar(x, y, 37, 30, 42, 70) || Math.hypot(x - 40, y - 15) < 4);
    expect(strokes).toHaveLength(2);
    expect(strokes[1][0][1]).toBeLessThan(22);
  });

  it("copes with an empty glyph", () => {
    expect(shape(() => false)).toEqual({ strokes: [], thickness: 0 });
  });
});
