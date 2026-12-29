import { beforeEach, describe, expect, it } from "vitest";
import type { DatabaseSync } from "node:sqlite";
import { boardOf, BOARDS, createChat, deleteChat, editChat, fileQuestion, getChat, listChats, moveChat, nameFrom, pickSubject, settleChats } from "./chats";
import { addSource, addTutorMessage, createStudySet, deleteSource, getArtifact, openDb, saveArtifact, tutorThread } from "./db";
import { getImage } from "./occlusion";
import { decksOf, dropLostFiles, fileId, getSource, keepFile, loadSlides, pageTexts, saveSlides } from "./slides";
import { turnsOf } from "./tutor/turns";

let db: DatabaseSync;
let beams: string;
let heat: string;
beforeEach(() => {
  db = openDb(":memory:");
  beams = createStudySet(db, "Mechanics of Materials").id;
  heat = createStudySet(db, "Thermodynamics").id;
  addSource(db, beams, "text", "Beams", [{ locator: "p. 1", text: "The bending moment of a simply supported beam." }]);
  addSource(db, heat, "text", "Cycles", [{ locator: "p. 1", text: "The Carnot cycle has the highest efficiency." }]);
});

describe("chats", () => {
  it("names a chat after its question", () => {
    expect(nameFrom("explain why $M$ is largest\nmore")).toBe("Why M is largest");
    expect(nameFrom("  ")).toBe("New chat");
    expect(nameFrom("word ".repeat(30)).length).toBeLessThanOrEqual(48);
  });

  it("lists pinned ones first, and threads from before chats had names", () => {
    addTutorMessage(db, beams, "old", "user", "What is shear force?");
    addTutorMessage(db, beams, "teach:1", "user", "My lesson");
    const a = createChat(db, heat, { type: "chat", ask: "Carnot cycle" });
    editChat(db, heat, a.thread, { pinned: true, title: "Carnot" });
    expect(listChats(db).map((c) => c.title)).toEqual(["Carnot", "What is shear force?"]);
  });

  it("deletes a chat with everything it kept, for good", () => {
    const c = createChat(db, beams, { type: "solve", ask: "Find M" });
    addTutorMessage(db, beams, c.thread, "user", "Find M");
    saveArtifact(db, beams, `work:${c.thread}`, { problem: "Find M", working: "" });
    deleteChat(db, beams, c.thread);
    expect(getChat(db, beams, c.thread)).toBeNull();
    expect(getArtifact(db, beams, `work:${c.thread}`)).toBeNull();
    // An older copy joined later brings its messages, not the chat.
    addTutorMessage(db, beams, c.thread, "user", "Find M");
    settleChats(db);
    expect(listChats(db)).toHaveLength(0);
    expect(tutorThread(db, beams, c.thread)).toHaveLength(0);
  });

  it("moves a chat with what it kept", () => {
    const c = createChat(db, beams, { type: "chat", ask: "Entropy" });
    addTutorMessage(db, beams, c.thread, "user", "Entropy");
    saveArtifact(db, beams, `summary:${c.thread}`, { s: 1 });
    const m = moveChat(db, beams, c.thread, heat)!;
    expect(m.setId).toBe(heat);
    expect(tutorThread(db, heat, m.thread)).toHaveLength(1);
    expect(getArtifact(db, heat, `summary:${m.thread}`)).toEqual({ s: 1 });
    expect(listChats(db).map((x) => x.setId)).toEqual([heat]);
  });

  it("files a question under the subject it is about", () => {
    expect(pickSubject(db, "Why is the bending moment largest in the middle of beams?")).toEqual({ id: beams, sure: false });
    expect(pickSubject(db, "Is this thermodynamics?")).toEqual({ id: heat, sure: true });
    expect(pickSubject(db, "What limits the efficiency of a Carnot engine?")).toEqual({ id: heat, sure: false });
    createChat(db, heat, { type: "chat", ask: "Anything" });
    expect(pickSubject(db, "zzz qqq")).toEqual({ id: heat, sure: false });
    createChat(db, beams, { type: "chat", ask: "Mohr circle" });
    expect(pickSubject(db, "Draw a Mohr circle")).toEqual({ id: beams, sure: false });
  });

  it("asks the AI unless a subject is named, and does without it when it fails", async () => {
    const cfg = { provider: "ollama", model: "m" } as const;
    let calls = 0;
    const says = (content: string) => (async () => (calls++, new Response(`${JSON.stringify({ message: { content }, done_reason: "stop" })}\n`))) as unknown as typeof fetch;
    // Newest first: 1 is Thermodynamics, 2 is Mechanics of Materials.
    expect(await fileQuestion(db, cfg, "What is a Mohr circle?", { fetchImpl: says('{"subject":2}') })).toBe(beams);
    expect(calls).toBe(1);
    expect(await fileQuestion(db, cfg, "Mechanics: the bending moment", { fetchImpl: says('{"subject":1}') })).toBe(beams);
    expect(calls).toBe(1);
    const none = (async () => { throw new Error("off"); }) as unknown as typeof fetch;
    createChat(db, heat, { type: "chat", ask: "Anything" });
    expect(await fileQuestion(db, cfg, "What is a Mohr circle?", { fetchImpl: none })).toBe(heat);
  });

  it("gives each subject a board of its own", () => {
    expect([boardOf(db, beams), boardOf(db, heat)]).toEqual(BOARDS.slice(0, 2));
  });
});

describe("slides", () => {
  const chunks = [{ locator: "p. 2", text: "Fourier" }, { locator: "p. 2", text: "k is conductivity" }, { locator: "p. 4", text: "Biot" }];

  it("puts the words of a page together", () => {
    expect(pageTexts(chunks)).toEqual({ 2: "Fourier\n\nk is conductivity", 4: "Biot" });
    expect(pageTexts([{ locator: "slide 3", text: "a" }, { locator: "\u00b6 1", text: "b" }, { locator: "image", text: "c" }])).toEqual({ 3: "a", 1: "c" });
  });

  it("keeps the file until its source is removed", () => {
    const s = addSource(db, heat, "pdf", "Heat.pdf", chunks);
    keepFile(db, heat, s.id, "Heat.pdf", new Uint8Array([37, 80, 68, 70]));
    expect(getImage(db, fileId(s.id))?.mime).toBe("application/pdf");
    dropLostFiles(db);
    expect(getImage(db, fileId(s.id))).toBeTruthy();
    const c = createChat(db, heat, { type: "slide", title: "Heat", source: s.id });
    editChat(db, heat, c.thread, { page: 4 });
    expect(decksOf(db, heat)).toMatchObject([{ name: "Heat.pdf", pages: 2, thread: c.thread, page: 4 }]);
    saveSlides(db, heat, c.thread, { points: { 4: [{ text: "Small Biot number" }] }, asked: [] });
    const moved = moveChat(db, heat, c.thread, beams)!;
    expect(loadSlides(db, beams, moved.thread).points[4]).toHaveLength(1);
    expect(getSource(db, moved.source!)?.name).toBe("Heat.pdf");
    deleteSource(db, s.id);
    expect(getImage(db, fileId(s.id))).toBeFalsy();
  });

  it("does not keep files that cannot be shown", () => {
    const s = addSource(db, heat, "pptx", "a.pptx", chunks);
    keepFile(db, heat, s.id, "a.pptx", new Uint8Array([1]));
    expect(getImage(db, fileId(s.id))).toBeFalsy();
  });
});

describe("the turns of a chat", () => {
  it("shows drawn answers as drawings and written ones as text", () => {
    const drawn = [{ t: "say", id: "s1", text: "Hello" }, { t: "await_student", prompt: "Now?", expected: "42" }].map((e) => JSON.stringify(e)).join("\n");
    const turns = turnsOf([{ role: "user", content: "a" }, { role: "assistant", content: drawn }, { role: "user", content: "b" }, { role: "assistant", content: "Written" }, { role: "user", content: "c" }]);
    expect(turns).toHaveLength(3);
    expect(turns[0].events).toHaveLength(2);
    expect(JSON.stringify(turns[0])).not.toContain("42");
    expect(turns[1].text).toBe("Written");
    expect(turns[2].text ?? turns[2].events).toBeUndefined();
  });
});
