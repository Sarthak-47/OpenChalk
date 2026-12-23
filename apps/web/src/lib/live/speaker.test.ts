import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BrowserSpeaker, pieces, rankVoices, splitWords } from "./speaker";

const voice = (name: string, localService: boolean, lang = "en-US") => ({ name, localService, lang, default: false }) as SpeechSynthesisVoice;

describe("pieces", () => {
  it("cuts at the ends of sentences and keeps every word in order", () => {
    const words = splitWords("First we find the current. Then, e.g. for a resistor, we use the voltage. Done.");
    const p = pieces(words);
    expect(p.map((x) => x.words.at(-1))).toEqual(["current.", "voltage.", "Done."]);
    expect(p.flatMap((x) => x.words)).toEqual(words);
    expect(p.map((x) => x.from)).toEqual([0, 5, 14]);
  });
  it("cuts a very long sentence at a comma, or anywhere if it must", () => {
    expect(pieces([...Array(12).fill("a"), "b,", ...Array(20).fill("c")])[0].words.at(-1)).toBe("b,");
    expect(pieces(Array(60).fill("a")).map((x) => x.words.length)).toEqual([24, 24, 12]);
  });
});

it("puts voices on this device first, and joke voices last", () => {
  expect(rankVoices([voice("Google US English", false), voice("Zarvox", true), voice("Microsoft Zira", true), voice("Anna", true, "de-DE"), voice("Samantha (Enhanced)", true, "en_US")]).map((v) => v.name)).toEqual([
    "Samantha (Enhanced)",
    "Microsoft Zira",
    "Google US English",
    "Zarvox",
  ]);
});

describe("BrowserSpeaker", () => {
  let behave: (u: SpeechSynthesisUtterance) => void;
  const said: string[] = [];
  const cancel = vi.fn();
  beforeEach(() => {
    vi.useFakeTimers();
    said.length = 0;
    cancel.mockClear();
    vi.stubGlobal("SpeechSynthesisUtterance", class { constructor(public text: string) {} });
    vi.stubGlobal("speechSynthesis", { getVoices: () => [], cancel, speak: (u: SpeechSynthesisUtterance) => (said.push(u.text), behave(u)) });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });
  const call = (u: SpeechSynthesisUtterance, name: "onstart" | "onend" | "onerror", e: object = {}) => (u[name] as ((e: object) => void) | null)?.(e);
  async function speak(text: string, signal = new AbortController().signal) {
    const heard: number[] = [];
    let done = false;
    const p = new BrowserSpeaker().speak(text, (i) => heard.push(i), signal).then(() => (done = true));
    return { heard, isDone: () => done, p };
  }
  const TEXT = "Current flows through the resistor. The voltage drops across it now.";

  it("names every word once and in order", async () => {
    behave = (u) => {
      setTimeout(() => call(u, "onstart"), 10);
      setTimeout(() => call(u, "onend"), 2000);
    };
    const s = await speak(TEXT);
    await vi.advanceTimersByTimeAsync(4100);
    expect(s.isDone()).toBe(true);
    expect(said).toHaveLength(2);
    expect(s.heard).toEqual(splitWords(TEXT).map((_, i) => i));
  });
  it("goes on when a voice never says it has ended", async () => {
    behave = (u) => void setTimeout(() => call(u, "onstart"), 10);
    const s = await speak(TEXT);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(s.isDone()).toBe(true);
    expect(s.heard).toHaveLength(splitWords(TEXT).length);
  });
  it("shows the words at reading speed when nothing can play them", async () => {
    behave = (u) => void setTimeout(() => call(u, "onerror", { error: "audio-hardware" }), 10);
    const s = await speak(TEXT);
    await vi.advanceTimersByTimeAsync(1000);
    expect(s.heard.length).toBeLessThan(6);
    await vi.advanceTimersByTimeAsync(5000);
    expect(s.isDone()).toBe(true);
  });
  it("stops at once, and says no more", async () => {
    behave = (u) => void setTimeout(() => call(u, "onstart"), 10);
    const stop = new AbortController();
    const s = await speak(TEXT, stop.signal);
    await vi.advanceTimersByTimeAsync(300);
    stop.abort();
    await vi.advanceTimersByTimeAsync(10);
    expect(s.isDone()).toBe(true);
    expect(said).toHaveLength(1);
    expect(cancel).toHaveBeenCalled();
    expect(s.heard.length).toBeLessThan(5);
  });
});
