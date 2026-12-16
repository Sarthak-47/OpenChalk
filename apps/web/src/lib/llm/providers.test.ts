import { describe, expect, it, vi } from "vitest";
import { chat, resolveBaseUrl } from "./providers";

describe("provider layer", () => {
  it("uses the provider's default base URL", () => {
    expect(resolveBaseUrl({ provider: "ollama", model: "qwen3:4b" })).toBe("http://localhost:11434/v1");
  });

  it("requires a key for cloud providers", async () => {
    await expect(chat({ provider: "groq", model: "x" }, [])).rejects.toThrow(/API key/);
  });

  it("sends an OpenAI-compatible request and returns the reply", async () => {
    const fetchImpl = vi.fn(async () =>
      new Response(JSON.stringify({ choices: [{ message: { content: "V = IR" } }] }), { status: 200 }),
    );
    const reply = await chat(
      { provider: "ollama", model: "qwen3:4b" },
      [{ role: "user", content: "Ohm's law?" }],
      { fetchImpl: fetchImpl as unknown as typeof fetch },
    );
    expect(reply).toBe("V = IR");
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("http://localhost:11434/v1/chat/completions");
    expect(JSON.parse(init.body as string)).toMatchObject({ model: "qwen3:4b" });
  });
});
