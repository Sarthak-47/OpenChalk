import { describe, expect, it } from "vitest";
import { openDb, createStudySet, saveArtifact } from "../db";
import { loadState, questionIn, readable } from "./session";

describe("tutor session", () => {
  it("finds the open question in a written reply", () => {
    expect(questionIn("KVL says the drops add up.\n\nSo what is the current when V = 12 V?")).toBe("So what is the current when V = 12 V?");
    expect(questionIn("Good.\n\nTry it with $R = 4$ kΩ")).toBe("Try it with $R = 4$ kΩ");
    expect(questionIn("That is the whole idea.")).toBeUndefined();
  });
  it("reads a live turn back as words", () => {
    expect(readable('{"t":"say","id":"a","text":"Hello."}\n{"t":"draw","id":"d","shape":"math","latex":"x=1"}\n{"t":"await_student","prompt":"And y?"}')).toBe("Hello. [board: x=1] And y?");
    expect(readable("plain")).toBe("plain");
  });
  it("starts afresh from state saved by an older version", () => {
    const db = openDb(":memory:");
    const s = createStudySet(db, "x");
    saveArtifact(db, s.id, "tutor:main", { attempts: 3, given: "hint" });
    expect(loadState(db, s.id, "main")).toEqual({ tries: 0, step: 0 });
  });
});
