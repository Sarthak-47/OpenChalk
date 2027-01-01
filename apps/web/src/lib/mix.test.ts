import { expect, it } from "vitest";
import { mixTopics } from "./mix";

const deck = (...tags: (string | null)[]) => tags.map((tag, i) => ({ id: i, tag }));
const run = (...tags: (string | null)[]) => mixTopics(deck(...tags));
const repeats = (cards: { tag: string | null }[]) => cards.filter((c, i) => i > 0 && c.tag === cards[i - 1].tag).length;

it("never asks one topic twice in a row when it can be avoided", () => {
  expect(run("A", "A", "A", "B", "B", "C").map((c) => c.tag)).toEqual(["A", "B", "A", "B", "A", "C"]);
  expect(repeats(run("B", "C", "A", "A", "A", "A"))).toBe(1);
  for (let n = 0; n < 300; n++) {
    const tags = Array.from({ length: 3 + (n % 40) }, (_, i) => "ABCDE"[(i * i * 7 + n * (i % 3)) % (2 + (n % 4))]);
    const most = Math.max(...[..."ABCDE"].map((t) => tags.filter((x) => x === t).length));
    const mixed = run(...tags);
    expect(repeats(mixed)).toBe(Math.max(0, 2 * most - tags.length - 1));
    expect(mixed.map((c) => c.id).sort((a, b) => a - b)).toEqual(tags.map((_, i) => i));
  }
});

it("keeps the card that waited longest first, and leaves one topic as it was", () => {
  expect(run("X", "Y", "Z")[0].id).toBe(0);
  expect(run("X", "X", "X").map((c) => c.id)).toEqual([0, 1, 2]);
  expect(run()).toEqual([]);
  expect(run(null, null, "A").map((c) => c.tag)).toEqual([null, "A", null]);
});

it("puts topics that are easily confused side by side", () => {
  const order = run("Merge sort", "Ohm's law", "Kirchhoff's laws", "Quick sort").map((c) => c.tag);
  expect(order).toEqual(["Merge sort", "Quick sort", "Ohm's law", "Kirchhoff's laws"]);
});
