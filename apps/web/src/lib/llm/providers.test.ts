import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { pauseFor, ModelError } from "./errors";
import { chat, chatJson, chatStream, extractJson, localContext, resolveBaseUrl } from "./providers";

const reply = (content: string) =>
  new Response([...content].map((c) => JSON.stringify({ message: { content: c } })).join("\n") + '\n{"done":true,"done_reason":"stop"}\n', { status: 200 });

describe("provider layer", () => {
  it("uses the provider's default base URL", () => {
    expect(resolveBaseUrl({ provider: "ollama", model: "qwen3:8b" })).toBe("http://localhost:11434/v1");
  });

  it("requires a key for cloud providers", async () => {
    await expect(chat({ provider: "groq", model: "x" }, [])).rejects.toThrow(/API key/);
  });

  it("asks Ollama for enough context and strips thinking", async () => {
    const fetchImpl = vi.fn(async () => reply("<think>hmm</think>V = IR"));
    const out = await chat({ provider: "ollama", model: "qwen3:8b" }, [{ role: "user", content: "Ohm?" }], {
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(out).toBe("V = IR");
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("http://localhost:11434/api/chat");
    expect(JSON.parse(String(init.body)).options.num_ctx).toBeGreaterThanOrEqual(8192);
  });

  it("stops a model that thinks in circles, and ends that request before the next", async () => {
    let open = 0;
    const seen: { think: boolean; open: number }[] = [];
    const fetchImpl = vi.fn(async (_: string, init: RequestInit) => {
      const { think } = JSON.parse(String(init.body));
      seen.push({ think, open });
      if (!think) return reply("V = IR");
      open++;
      return new Response(
        new ReadableStream({
          pull: (c) => c.enqueue(new TextEncoder().encode(`${JSON.stringify({ message: { thinking: "but wait ".repeat(20) } })}\n`)),
          cancel: () => void open--,
        }),
      );
    });
    const out = await chat({ provider: "ollama", model: "m" }, [{ role: "user", content: "Ohm?" }], { think: true, fetchImpl: fetchImpl as unknown as typeof fetch });
    expect(out).toBe("V = IR");
    expect(seen).toEqual([{ think: true, open: 0 }, { think: false, open: 0 }]);
  });

  it("takes no more room on the graphics card than the prompt needs", () => {
    const ask = (n: number) => [{ role: "user" as const, content: "a".repeat(n) }];
    expect(localContext(ask(9000), {})).toBe(12_288);
    expect(localContext(ask(30_000), {})).toBe(16_384);
    expect(localContext(ask(60_000), {})).toBe(24_576);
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
    for await (const d of chatStream({ provider: "groq", model: "m", apiKey: "k" }, [], { fetchImpl: fetchImpl as unknown as typeof fetch })) text += d;
    expect(text).toBe("Hello");
  });

  it("says so when a reply was cut off, instead of using half of it", async () => {
    const cut = vi.fn(async () => new Response('{"message":{"content":"{\\"n\\":"}}\n{"done":true,"done_reason":"length"}\n'));
    await expect(chat({ provider: "ollama", model: "m" }, [], { fetchImpl: cut as unknown as typeof fetch })).rejects.toThrow(/ran out of room/);
  });

  const sse = (text: string) => new Response(`data: ${JSON.stringify({ choices: [{ delta: { content: text } }] })}\n\ndata: [DONE]\n`);
  const whole = (content: string, finish_reason = "stop") => Response.json({ choices: [{ message: { content }, finish_reason }] });
  const sent = (f: ReturnType<typeof vi.fn>, n = 0) => JSON.parse(String((f.mock.calls[n] as unknown as [string, RequestInit])[1].body));
  const N = z.object({ n: z.number() });
  const as = (f: unknown) => ({ fetchImpl: f as typeof fetch });

  it("asks each service for less thinking in its own words", async () => {
    const f = vi.fn(async () => sse("ok"));
    await chat({ provider: "openai", model: "gpt-6-luna", apiKey: "k" }, [], as(f));
    await chat({ provider: "groq", model: "openai/gpt-oss-120b", apiKey: "k" }, [], as(f));
    await chat({ provider: "openrouter", model: "x/y", apiKey: "k" }, [], as(f));
    expect(sent(f, 0)).toMatchObject({ reasoning_effort: "none" });
    expect(sent(f, 0)).not.toHaveProperty("temperature");
    expect(sent(f, 1)).toMatchObject({ reasoning_effort: "low", temperature: 0.3 });
    expect(sent(f, 2)).not.toHaveProperty("reasoning_effort");
  });

  it("holds Groq to a schema without streaming, and notices a cut-off reply", async () => {
    const f = vi.fn(async () => whole('{"n":4}'));
    expect(await chatJson({ provider: "groq", model: "m", apiKey: "k" }, [], N, as(f))).toEqual({ n: 4 });
    expect(sent(f)).toMatchObject({ stream: false, response_format: { type: "json_schema" } });
    const cut = vi.fn(async () => whole('{"n":', "length"));
    await expect(chatJson({ provider: "groq", model: "m", apiKey: "k" }, [], N, as(cut))).rejects.toThrow(/ran out of room/);
  });

  it("asks without the schema when a model cannot take one", async () => {
    const f = vi.fn().mockResolvedValueOnce(new Response("no schemas here", { status: 400 })).mockResolvedValueOnce(sse('{"n":5}'));
    expect(await chatJson({ provider: "openrouter", model: "m", apiKey: "k" }, [], N, as(f))).toEqual({ n: 5 });
    expect(sent(f, 1)).not.toHaveProperty("response_format");
  });

  it("says what is wrong: key, credit, limit or a refusal", async () => {
    const say = (status: number) => chat({ provider: "openai", model: "m", apiKey: "k" }, [], { patient: false, ...as(vi.fn(async () => new Response("region not supported", { status, headers: { "retry-after": "3600" } }))) });
    await expect(say(401)).rejects.toThrow(/did not accept the API key/);
    await expect(say(402)).rejects.toThrow(/no credit/);
    await expect(say(403)).rejects.toThrow(/region not supported/);
    await expect(say(429)).rejects.toThrow(/limit for now/);
  });

  it("waits for a busy service, but not for tomorrow", () => {
    const busy = (after?: number) => new ModelError("", 429, after);
    expect(pauseFor(busy(20), 0, true)).toBeGreaterThanOrEqual(20_000);
    expect(pauseFor(busy(20), 0, false)).toBeNull();
    expect(pauseFor(busy(3600), 0, true)).toBeNull();
    expect(pauseFor(busy(), 4, true)).toBeNull();
    expect(pauseFor(new ModelError("", 401), 0, true)).toBeNull();
  });

  it("tells an online model when the student is under 18", async () => {
    const f = vi.fn(async () => sse("ok"));
    await chat({ provider: "openai", model: "m", apiKey: "k", under18: true }, [{ role: "user", content: "Hi" }], as(f));
    expect(sent(f).messages[0]).toMatchObject({ role: "system", content: expect.stringContaining("under 18") });
  });
});
