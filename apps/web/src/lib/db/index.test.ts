import { describe, expect, it } from "vitest";
import {
  addSource,
  addTutorMessage,
  calibration,
  createStudySet,
  deleteSource,
  getArtifact,
  listSources,
  listStudySets,
  openDb,
  recordAttempt,
  remarkAttempt,
  saveArtifact,
  searchChunks,
  tutorThread,
} from "./index";

describe("local database", () => {
  it("creates and lists study sets", () => {
    const db = openDb(":memory:");
    createStudySet(db, "Thermodynamics", "Mechanical");
    createStudySet(db, "Network Theory", "Electrical");
    expect(listStudySets(db).map((s) => s.title)).toEqual(["Network Theory", "Thermodynamics"]);
  });

  it("stores chunks and finds them by full-text search within a set", () => {
    const db = openDb(":memory:");
    const a = createStudySet(db, "Circuits");
    const b = createStudySet(db, "Other");
    addSource(db, a.id, "pdf", "lec1.pdf", [
      { locator: "p. 1", text: "Kirchhoff's current law: currents into a node sum to zero." },
      { locator: "p. 2", text: "Thevenin equivalent replaces a network with a source and resistor." },
    ]);
    addSource(db, b.id, "text", "x.txt", [{ locator: "¶ 1", text: "Kirchhoff appears here too." }]);
    const hits = searchChunks(db, a.id, "what does Kirchhoff say about a node?");
    expect(hits).toHaveLength(1);
    expect(hits[0]).toMatchObject({ locator: "p. 1", source_name: "lec1.pdf" });
  });

  it("deleting a source removes its chunks from search", () => {
    const db = openDb(":memory:");
    const s = createStudySet(db, "Circuits");
    const src = addSource(db, s.id, "text", "a.txt", [{ locator: "¶ 1", text: "Norton theorem" }]);
    deleteSource(db, src.id);
    expect(listSources(db, s.id)).toHaveLength(0);
    expect(searchChunks(db, s.id, "Norton")).toHaveLength(0);
  });

  it("returns chat history as plain objects, which pages can pass to the browser", () => {
    const db = openDb(":memory:");
    const set = createStudySet(db, "A");
    addTutorMessage(db, set.id, "main", "user", "Hi");
    expect(Object.getPrototypeOf(tutorThread(db, set.id, "main")[0])).toBe(Object.prototype);
  });

  it("saves artifacts and computes calibration", () => {
    const db = openDb(":memory:");
    const s = createStudySet(db, "Mechanics");
    saveArtifact(db, s.id, "notes", { sections: [] });
    expect(getArtifact(db, s.id, "notes")).toEqual({ sections: [] });
    recordAttempt(db, { setId: s.id, activity: "quiz", question: "q1", correct: true, confidence: 5 });
    recordAttempt(db, { setId: s.id, activity: "quiz", question: "q2", correct: false, confidence: 5 });
    expect(calibration(db, s.id)).toEqual([{ confidence: 5, n: 2, accuracy: 0.5 }]);
    remarkAttempt(db, { setId: s.id, activity: "quiz", question: "q2", correct: true, score: 0.8 });
    expect(calibration(db, s.id)).toEqual([{ confidence: 5, n: 2, accuracy: 1 }]);
  });
});
