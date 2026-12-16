import { describe, expect, it } from "vitest";
import { classify, stepState } from "./session";

describe("tutor session", () => {
  it("reads help requests, attempts and 'show me'", () => {
    expect(classify("I'm stuck, hint please")).toEqual({ kind: "ask_for_help" });
    expect(classify("just tell me the answer")).toEqual({ kind: "show_me" });
    expect(classify("I = 12/4000 = 3 mA")).toEqual({ kind: "attempt", correct: false });
  });

  it("climbs the ladder one rung per turn and never jumps to the solution", () => {
    let s = { attempts: 0, given: null } as Parameters<typeof stepState>[0];
    const seen: string[] = [];
    for (const msg of ["help", "help", "help", "help"]) {
      const r = stepState(s, msg);
      seen.push(r.help);
      s = r.state;
    }
    expect(seen).toEqual(["question", "hint", "partial_step", "partial_step"]);
  });

  it("resets the ladder on a new topic", () => {
    const r = stepState({ attempts: 3, given: "solution" }, "let's do a new problem");
    expect(r.state.given).toBe(r.help);
    expect(r.state.attempts).toBe(1);
  });
});
