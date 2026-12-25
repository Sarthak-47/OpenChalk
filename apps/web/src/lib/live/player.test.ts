import { describe, expect, it } from "vitest";
import type { BoardEvent } from "../whiteboard/events";
import { LivePlayer, type BoardSink } from "./player";
import { anchorIndex, type Speaker } from "./speaker";

/** A speaker that "says" one word per tick and logs it. */
function fakeSpeaker(log: string[]): Speaker {
  return {
    kind: "silent",
    async speak(text, onWord, signal) {
      const words = text.split(/\s+/);
      for (let i = 0; i < words.length && !signal.aborted; i++) {
        log.push(`word:${words[i]}`);
        onWord(i);
        await new Promise((r) => setTimeout(r, 1));
      }
    },
    stop() {},
  };
}

function sink(log: string[]): BoardSink {
  return {
    draw: (e) => log.push(`draw:${e.id}`),
    annotate: (e) => log.push(`annotate:${e.target}`),
    clear: () => log.push("clear"),
    busyFor: () => 0,
  };
}

const play = (events: BoardEvent[], log: string[]) =>
  new Promise<void>((resolve) => {
    const p = new LivePlayer(sink(log), fakeSpeaker(log), { onCaption() {}, onAwait: (q) => log.push(`await:${q}`), onIdle: resolve });
    events.forEach((e) => p.push(e));
    p.end();
  });

describe("live player sync", () => {
  it("finds anchor words loosely", () => {
    expect(anchorIndex("Ohm's law links voltage", "law")).toBe(1);
    expect(anchorIndex("Ohm's law links voltage", "Ohm's")).toBe(0);
    expect(anchorIndex("Ohm's law links voltage", "missing")).toBe(0);
  });

  it("draws exactly when the voice reaches the anchor word", async () => {
    const log: string[] = [];
    await play(
      [
        { t: "say", id: "s1", text: "Ohm's law links voltage and current" },
        { t: "draw", id: "d1", shape: "math", latex: "V=IR", at: { say: "s1", word: "voltage" } },
        { t: "await_student", prompt: "Try it" },
      ],
      log,
    );
    expect(log.indexOf("draw:d1")).toBe(log.indexOf("word:voltage") + 1);
    expect(log[log.length - 1]).toBe("await:Try it");
  });

  it("plays unanchored drawings between sentences, in order", async () => {
    const log: string[] = [];
    await play(
      [
        { t: "say", id: "s1", text: "First" },
        { t: "draw", id: "d1", shape: "text", text: "A" },
        { t: "say", id: "s2", text: "Second" },
      ],
      log,
    );
    expect(log).toEqual(["word:First", "draw:d1", "word:Second"]);
  });

  it("stops at once on barge-in and reports what was said", async () => {
    const log: string[] = [];
    const p = new LivePlayer(sink(log), fakeSpeaker(log), { onCaption() {}, onAwait() {}, onIdle() {} });
    p.push({ t: "say", id: "s1", text: "one two three four five six seven eight" });
    await new Promise((r) => setTimeout(r, 4));
    const said = p.stop();
    const spokenWords = log.filter((l) => l.startsWith("word:")).length;
    expect(spokenWords).toBeLessThan(8);
    expect(said.endsWith("…")).toBe(true);
  });
});

describe("no silence between sentences", () => {
  it("prepares the next sentence while this one is spoken", async () => {
    const log: string[] = [];
    const speaker: Speaker = { ...fakeSpeaker(log), prepare: (t) => void log.push(`prepare:${t}`) };
    const p = new LivePlayer(sink(log), speaker, { onCaption() {}, onAwait() {}, onIdle() {} });
    p.push({ t: "say", id: "s1", text: "one two" });
    p.push({ t: "say", id: "s2", text: "three" });
    p.push({ t: "say", id: "s3", text: "four" });
    p.end();
    await new Promise((r) => setTimeout(r, 200));
    const at = (x: string) => log.indexOf(x);
    expect(at("prepare:three")).toBeGreaterThanOrEqual(0);
    expect(at("prepare:three")).toBeLessThan(at("word:three"));
    expect(at("prepare:four")).toBeLessThan(at("word:four"));
    expect(log).not.toContain("prepare:one two");
  });
});
