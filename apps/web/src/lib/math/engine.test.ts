import { afterEach, describe, expect, it, vi } from "vitest";
import { NO_LOCAL_STT, transcribeRecording } from "./engine";

afterEach(() => vi.restoreAllMocks());

function stream(lines: unknown[]): Response {
  const body = new ReadableStream({
    start(c) {
      const text = lines.map((l) => JSON.stringify(l) + "\n").join("");
      // Split mid-line to check buffering.
      c.enqueue(new TextEncoder().encode(text.slice(0, 25)));
      c.enqueue(new TextEncoder().encode(text.slice(25)));
      c.close();
    },
  });
  return new Response(body, { status: 200 });
}

describe("transcribeRecording", () => {
  it("reports progress and returns timestamped passages", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      stream([
        { type: "progress", fraction: 0.5 },
        { type: "progress", fraction: 1 },
        { type: "done", segments: [{ locator: "at 0:00", text: "Today we look at KCL." }], seconds: 61 },
      ]),
    );
    const seen: number[] = [];
    const out = await transcribeRecording("l.mp3", new Uint8Array([1, 2]), (f) => seen.push(f));
    expect(seen).toEqual([0.5, 1]);
    expect(out).toEqual([{ locator: "at 0:00", text: "Today we look at KCL." }]);
  });

  it("explains what to do when local speech is not set up", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("{}", { status: 503 }));
    await expect(transcribeRecording("l.mp3", new Uint8Array())).rejects.toThrow(NO_LOCAL_STT);
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new TypeError("fetch failed"));
    await expect(transcribeRecording("l.mp3", new Uint8Array())).rejects.toThrow(NO_LOCAL_STT);
  });

  it("passes on errors from the engine", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(stream([{ type: "error", error: "Could not read the audio in this file (x)." }]));
    await expect(transcribeRecording("l.mp3", new Uint8Array())).rejects.toThrow("Could not read the audio");
  });
});
