import { describe, expect, it } from "vitest";
import { findWords, penPath, placeNote, type TextBox } from "./slide-marks";

const box = (text: string, x: number, y: number): TextBox => ({ text, x, y, w: text.length * 10, h: 20 });
const page = [box("Fourier's law of", 100, 100), box("conduction", 270, 100), box("The minus sign matters", 100, 140)];

describe("finding words on a slide", () => {
  it("finds words inside a longer run of text", () => {
    const [r] = findWords("minus sign", page);
    expect(r.x).toBeCloseTo(140);
    expect(r.w).toBeCloseTo(100);
  });
  it("joins runs on one line, and ignores case, spaces and punctuation", () => {
    expect(findWords("law of  Conduction!", page)).toHaveLength(1);
    expect(findWords("FOURIERS LAW", page)[0].x).toBe(100);
  });
  it("gives a box for each line", () => {
    expect(findWords("conduction The minus", page)).toHaveLength(2);
  });
  it("makes do with the start when the end was misquoted", () => {
    expect(findWords("The minus sign counts", page)).toHaveLength(1);
  });
  it("finds a formula set in italic letters, and words that others were put around", () => {
    expect(findWords("E = kT", [box("𝐸 = 𝑘𝑇", 0, 0)])).toHaveLength(1);
    expect(findWords("k is the thermal conductivity", [box("thermal conductivity in W/mK", 50, 0)])[0]?.x).toBe(50);
  });
  it("marks nothing when the words are not there", () => {
    expect(findWords("entropy", page)).toEqual([]);
    expect(findWords("", page)).toEqual([]);
  });
});

describe("the tutor's pen", () => {
  it("draws finite paths", () => {
    for (const m of ["circle", "underline"] as const) expect(penPath(page[0], m)).not.toMatch(/NaN|Infinity/);
  });
  it("puts a note where it covers no words", () => {
    const [r] = findWords("Fourier's law", page);
    const at = placeNote(r, "the topic", page, 700)!;
    expect(at.x).toBeGreaterThan(370);
  });
  it("leaves the note out of a full page", () => {
    const full = Array.from({ length: 30 }, (_, i) => ({ text: "x", x: 0, y: i * 24, w: 1000, h: 22 }));
    expect(placeNote(full[10], "the topic", full, 720)).toBeNull();
  });
});
