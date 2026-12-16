import { describe, expect, it } from "vitest";
import { nextHelp } from "./policy";

describe("attempt-first help ladder", () => {
  it("starts with a guiding question, not an answer", () => {
    expect(nextHelp({ attempts: 0, given: null }, { kind: "ask_for_help" })).toBe("question");
  });

  it("gives no help when the attempt is correct", () => {
    expect(nextHelp({ attempts: 0, given: null }, { kind: "attempt", correct: true })).toBeNull();
  });

  it("escalates one rung at a time", () => {
    expect(nextHelp({ attempts: 1, given: "question" }, { kind: "attempt", correct: false })).toBe("hint");
  });

  it("refuses the full solution before two attempts", () => {
    expect(nextHelp({ attempts: 0, given: "partial_step" }, { kind: "ask_for_help" })).toBe("partial_step");
  });

  it("gives the solution after two wrong attempts", () => {
    expect(nextHelp({ attempts: 1, given: "partial_step" }, { kind: "attempt", correct: false })).toBe("solution");
  });

  it("'show me' needs at least one attempt", () => {
    expect(nextHelp({ attempts: 0, given: null }, { kind: "show_me" })).toBe("question");
    expect(nextHelp({ attempts: 1, given: null }, { kind: "show_me" })).toBe("solution");
  });
});
