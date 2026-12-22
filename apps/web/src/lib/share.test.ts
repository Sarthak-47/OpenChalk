import { describe, expect, it } from "vitest";
import { insertCards, listCards } from "./cards";
import { addSource, addTutorMessage, createStudySet, getArtifact, getStudySet, listSources, listStudySets, openDb, saveArtifact, sourceChunks } from "./db";
import { again, chunkOf, clock, leftOf, startFocus, togglePause } from "./focus";
import { addOcclusionCards, getImage } from "./occlusion";
import { exportSet, importSet } from "./share";

function library() {
  const db = openDb(":memory:");
  const set = createStudySet(db, "Circuits", "EE");
  const src = addSource(db, set.id, "pdf", "Notes.pdf", [{ locator: "p. 1", text: "Secret source words about loads." }]);
  const chunk = sourceChunks(db, src.id)[0].id;
  const citation = { chunkId: chunk, source: "Notes.pdf", locator: "p. 1", quote: "loads", verified: true };
  saveArtifact(db, set.id, "notes", { level: "standard", generatedAt: "now", sections: [{ heading: "Loads", points: [{ text: "A load draws current.", citation }] }] });
  saveArtifact(db, set.id, "exammap", { generatedAt: "now", papers: [{ sourceId: src.id, name: "Paper", questions: [{ number: "1", text: "Define load.", marks: 2, locator: "p. 1", topic: "Loads" }] }] });
  saveArtifact(db, set.id, "podcast", { title: "Ep", minutes: 5, generatedAt: "now", lines: [{ host: "A", text: "Hello", citation: null }, { host: "B", text: "Hi", citation: null }] });
  saveArtifact(db, set.id, "exam", { date: "2026-12-30", minutesPerDay: 60, mockMinutes: 60 });
  addTutorMessage(db, set.id, "main", "user", "private question");
  insertCards(db, set.id, [
    { kind: "basic", front: "Load?", back: "Draws current", tag: "Loads", citation, status: "active" },
    { kind: "basic", front: "What I got wrong", back: "x", origin: "mistake", status: "active" },
  ]);
  addOcclusionCards(db, set.id, "Pump", "data:image/png;base64,iVBORw0KGgo=", [{ x: 0, y: 0, w: 0.5, h: 0.5, label: "Impeller" }]);
  return { db, id: set.id, src: src.id };
}

describe("sharing", () => {
  it("rebuilds the subject with its own ids", () => {
    const { db, id, src } = library();
    const copy = importSet(db, JSON.stringify(exportSet(db, id, { sources: true })));
    expect(getStudySet(db, copy)).toMatchObject({ title: "Circuits", subject: "EE" });
    for (const kind of ["notes", "exammap", "podcast"]) expect(getArtifact(db, copy, kind), kind).toBeTruthy();
    const mine = listSources(db, copy)[0];
    expect(mine.id).not.toBe(src);
    const chunk = sourceChunks(db, mine.id)[0].id;
    const cards = listCards(db, copy, "active");
    expect(cards.map((c) => c.front).sort()).toEqual(["Load?", "Pump"]);
    expect(cards.find((c) => c.front === "Load?")!.citation!.chunkId).toBe(chunk);
    const picture = cards.find((c) => c.kind === "occlusion")!.occlusion!.image;
    expect(getImage(db, picture)?.mime).toBe("image/png");
    expect(getArtifact<{ papers: { sourceId: string }[] }>(db, copy, "exammap")!.papers[0].sourceId).toBe(mine.id);
  });

  it("keeps personal things out, and source text unless asked", () => {
    const { db, id } = library();
    const full = JSON.stringify(exportSet(db, id, { sources: true }));
    for (const s of ["What I got wrong", "private question", "2026-12-30", "fsrs"]) expect(full).not.toContain(s);
    const light = JSON.stringify(exportSet(db, id, { sources: false }));
    expect(light).not.toContain("Secret source words");
    expect(light).not.toContain("Define load.");
    expect(light).toContain("A load draws current.");
  });

  it("refuses damaged or foreign files and leaves nothing behind", () => {
    const { db, id } = library();
    const file = exportSet(db, id, { sources: false });
    const before = listStudySets(db).length;
    const tries: [unknown, string][] = [
      ["hello", "not an OpenChalk file"],
      [{ ...file, version: 9 }, "newer version"],
      [{ ...file, cards: [{ front: 1 }] }, "damaged"],
      [{ ...file, images: { a: "data:image/svg+xml;base64,PHN2Zz4=" } }, "JPEG"],
    ];
    for (const [f, message] of tries) expect(() => importSet(db, typeof f === "string" ? f : JSON.stringify(f))).toThrow(message);
    expect(listStudySets(db)).toHaveLength(before);
  });
});

describe("focus timer", () => {
  it("pauses, carries on and starts again", () => {
    const f = startFocus({ title: "Quiz", href: "/x" }, chunkOf(60), 0);
    expect(clock(leftOf(f, 0))).toBe("25:00");
    const p = togglePause(f, 60_000);
    expect(leftOf(p, 999_999_999)).toBe(24 * 60_000);
    expect(leftOf(togglePause(p, 100_000), 160_000)).toBe(23 * 60_000);
    expect(leftOf(f, 26 * 60_000)).toBe(0);
    expect(again(f, "break", 5, 0)).toMatchObject({ mode: "break", title: "Quiz", left: 300_000 });
    expect(chunkOf(1)).toBe(5);
  });
});
