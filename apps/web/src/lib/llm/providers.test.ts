import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { chat, chatJson, chatStream, extractJson, resolveBaseUrl } from "./providers";

const reply = (content: string) =>
  new Response(JSON.stringify({ choices: [{ message: { content } }] }), { status: 200 });

describe("provider layer", () => {
  it("uses the provider's default base URL", () => {
    expect(resolveBaseUrl({ provider: "ollama", model: "qwen3:8b" })).toBe("http://localhost:11434/v1");
  });

  it("requires a key for cloud providers", async () => {
    await expect(chat({ provider: "groq", model: "x" }, [])).rejects.toThrow(/API key/);
  });

  it("sends an OpenAI-compatible request and strips thinking", async () => {
    const fetchImpl = vi.fn(async () => reply("<think>hmm</think>V = IR"));
    const out = await chat({ provider: "ollama", model: "qwen3:8b" }, [{ role: "user", content: "Ohm?" }], {
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(out).toBe("V = IR");
    const [url] = fetchImpl.mock.calls[0] as unknown as [string];
    expect(url).toBe("http://localhost:11434/v1/chat/completions");
  });

  it("extracts JSON wrapped in prose or fences", () => {
    expect(extractJson('```json\n{"a":1}\n```')).toEqual({ a: 1 });
    expect(extractJson('Here you go: {"a":2} hope that helps')).toEqual({ a: 2 });
  });

  it("retries once when JSON fails validation", async () => {
    const fetchImpl = vi.fn().mockResolvedValueOnce(reply('{"n":"x"}')).mockResolvedValueOnce(reply('{"n":3}'));
    const out = await chatJson({ provider: "ollama", model: "m" }, [], z.object({ n: z.number() }), {
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(out).toEqual({ n: 3 });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("streams deltas and hides think blocks", async () => {
    const sse = ["<think>", "plan", "</think>Hel", "lo"]
      .map((c) => `data: ${JSON.stringify({ choices: [{ delta: { content: c } }] })}\n`)
      .join("") + "data: [DONE]\n";
    const fetchImpl = vi.fn(async () => new Response(sse, { status: 200 }));
    let text = "";
    for await (const d of chatStream({ provider: "ollama", model: "m" }, [], { fetchImpl: fetchImpl as unknown as typeof fetch })) text += d;
    expect(text).toBe("Hello");
  });
});
