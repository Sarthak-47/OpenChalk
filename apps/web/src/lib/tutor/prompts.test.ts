import { describe, expect, it } from "vitest";
import { liveSystem, tutorSystem } from "./prompts";

const ctx = "[C1] (DC circuit notes, ¶ 1–6)\nOhm's law...\n\n---\n\n[C2] (lab.pdf, p. 4)\nKCL...";

describe("tutor prompt citations", () => {
  it("uses the student's own source as the citation example", () => {
    const p = tutorSystem({ help: "hint", context: ctx });
    expect(p).toContain("for example (DC circuit notes, ¶ 1–6)");
    expect(p).not.toContain("lec1.pdf");
  });
  it("hides internal passage labels from the tutor", () => {
    for (const p of [tutorSystem({ help: "hint", context: ctx }), liveSystem(ctx, "hint")]) {
      expect(p).not.toMatch(/\[C\d+\]/);
      expect(p).toContain("[From: lab.pdf, p. 4]");
    }
  });
});
