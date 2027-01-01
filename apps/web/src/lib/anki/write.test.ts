import { State } from "ts-fsrs";
import { expect, it } from "vitest";
import { insertCards, listCards, reviewCard, toCsv } from "../cards";
import { createStudySet, openDb } from "../db";
import { addOcclusionCards, getImage, keepPicture } from "../occlusion";
import { pictureMark, piecesOf } from "../pictures";
import { exportSet, importSet } from "../share";
import { replay } from "../merge";
import { readPackage } from "./read";
import { toHtml, writePackage } from "./write";

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const at = new Date("2027-01-02T12:00:00Z");

async function library() {
  const db = openDb(":memory:");
  const set = createStudySet(db, "Circuits", "EE").id;
  const p = await keepPicture(db, set, { mime: "image/png", data: new Uint8Array(PNG) });
  p.save();
  insertCards(db, set, [
    { kind: "basic", front: 'If "a" < b & c > d', back: "$x < 3$ and **bold**\n$$\\frac{a}{b}$$", tag: "AC circuits", status: "active" },
    { kind: "derivation", front: "Derive it", back: "done", steps: ["First $a$", "Then $b$"], status: "active" },
    { kind: "basic", front: `Name it\n\n${pictureMark(p.id)}`, back: "A coil", status: "active" },
    { kind: "cloze", front: "The ____ law", back: "first", status: "active" },
  ], at);
  addOcclusionCards(db, set, "Pump", `data:image/png;base64,${PNG.toString("base64")}`, [{ x: 0, y: 0, w: 0.5, h: 0.5, label: "Impeller" }, { x: 0.5, y: 0.5, w: 0.2, h: 0.2, label: "Casing" }]);
  return { db, set, picture: p.id };
}

it("comes back the same from its own package", async () => {
  const { db, set } = await library();
  const first = listCards(db, set)[0];
  reviewCard(db, first.id, "good", at);
  reviewCard(db, first.id, "good", new Date("2027-01-03T12:00:00Z"));
  const mine = listCards(db, set);
  const { cards, pictures, learned } = await readPackage(await writePackage(mine, "OpenChalk::Circuits", (id) => getImage(db, id), at), at);
  expect(cards.map((c) => [c.front, c.back]).slice(0, 2)).toEqual([[mine[0].front, mine[0].back], ["Derive it", "1. First $a$\n2. Then $b$"]]);
  expect(cards[0].tag).toBe("AC circuits");
  expect(cards).toHaveLength(6);
  expect([...pictures.values()].map((p) => p.data.length)).toEqual([PNG.length, PNG.length]);
  const covered = cards.filter((c) => c.occlusion);
  expect(covered.map((c) => [c.front, c.back, c.occlusion!.target, c.occlusion!.boxes])).toEqual(mine.filter((c) => c.occlusion).map((c) => [c.front, c.back, c.occlusion!.target, c.occlusion!.boxes]));
  expect(learned).toBe(1);
  expect(cards[0].fsrs).toMatchObject({ state: State.Review, reps: 2, stability: expect.closeTo(mine[0].fsrs.stability, 3), difficulty: expect.closeTo(mine[0].fsrs.difficulty, 2) });
});

it("writes what a web page can show and nothing that would run", () => {
  expect(toHtml("`a<b` <script>x</script> $a<b$", () => undefined)).toBe("<code>a&lt;b</code> &lt;script&gt;x&lt;/script&gt; \\(a&lt;b\\)");
});

it("adds a deck once, however often it comes, and keeps two answers to one question", async () => {
  const { db, set } = await library();
  const before = listCards(db, set).length;
  const deck = [{ kind: "basic" as const, front: "Efficiency?", back: "Output / input" }, { kind: "basic" as const, front: "Efficiency?", back: "$1 - T_c/T_h$" }];
  expect(insertCards(db, set, deck, at, true)).toBe(2);
  expect(insertCards(db, set, deck, at, true)).toBe(0);
  const o = listCards(db, set).find((c) => c.occlusion)!;
  expect(insertCards(db, set, [o].map((c) => ({ kind: c.kind, front: c.front, back: c.back, occlusion: c.occlusion })), at, true)).toBe(0);
  expect(listCards(db, set)).toHaveLength(before + 2);
});

it("goes on from what was learned before, here and when two devices come together", async () => {
  const { db, set } = await library();
  const known = { ...listCards(db, set)[0].fsrs, state: State.Review, stability: 40, difficulty: 5, reps: 9, scheduled_days: 40, due: at, last_review: new Date("2026-11-23T12:00:00Z") };
  insertCards(db, set, [{ kind: "basic", front: "Old friend", back: "x", fsrs: known, status: "active" }], at);
  const id = listCards(db, set).find((c) => c.front === "Old friend")!.id;
  const after = reviewCard(db, id, "good", at);
  expect(after.fsrs.stability).toBeGreaterThan(40);
  expect(after.fsrs).toMatchObject({ reps: 10, base: { reps: 9, stability: 40 } });
  const again = replay([{ uid: "1", grade: "good", reviewed_at: at.toISOString() }], after.fsrs.base);
  expect(again.stability).toBe(after.fsrs.stability);
  expect(again.base).toBe(after.fsrs.base);
});

it("takes the pictures of a card along when a subject is shared, and leaves them out of plain text", async () => {
  const { db, set, picture } = await library();
  const copy = importSet(db, JSON.stringify(exportSet(db, set, { sources: false })));
  const card = listCards(db, copy).find((c) => c.front.startsWith("Name it"))!;
  const shown = piecesOf(card.front).find((p) => "id" in p) as { id: string };
  expect(shown.id).not.toBe(picture);
  expect(getImage(db, shown.id)!.data).toHaveLength(PNG.length);
  expect(toCsv(listCards(db, set))).toContain("\nName it,A coil,");
});
