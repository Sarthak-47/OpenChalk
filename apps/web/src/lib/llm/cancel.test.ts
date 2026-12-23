import { afterEach, describe, expect, it, vi } from "vitest";
import { fromBase64, toBase64 } from "../bytes";
import { openDb } from "../db";
import { getProviderConfig } from "../settings";
import { cancelSignal, withCancel } from "./cancel";
import { chat, chatStream, type ProviderConfig } from "./providers";

const cfg: ProviderConfig = { provider: "groq", model: "m", apiKey: "k" };
afterEach(() => vi.unstubAllGlobals());

/** A provider that never answers, but stops when told to. */
function hang() {
  const seen: (AbortSignal | null | undefined)[] = [];
  vi.stubGlobal("fetch", (_url: string, init: RequestInit) => {
    seen.push(init.signal);
    return new Promise((_, no) => init.signal?.addEventListener("abort", () => no(new DOMException("stopped", "AbortError"))));
  });
  return seen;
}

describe("cancelling a job", () => {
  it("stops the model call it started, and not another one", async () => {
    const seen = hang();
    const a = new AbortController();
    const b = new AbortController();
    const first = chat({ ...withCancel(cfg, a.signal) }, [{ role: "user", content: "hi" }]);
    const second = chatStream(withCancel(cfg, b.signal), [{ role: "user", content: "hi" }]).next();
    const stopped = expect(first).rejects.toThrow("stopped");
    await vi.waitFor(() => expect(seen).toHaveLength(2));
    a.abort();
    await stopped;
    expect(b.signal.aborted).toBe(false);
    b.abort();
    await expect(second).rejects.toThrow("stopped");
  });

  it("travels with the saved provider, and is never saved or sent", () => {
    const { signal } = new AbortController();
    const got = getProviderConfig(openDb(":memory:"), signal);
    expect(cancelSignal(got)).toBe(signal);
    expect(JSON.parse(JSON.stringify(got))).toEqual(getProviderConfig(openDb(":memory:")));
  });
});

it("base64 survives a round trip, past one chunk", () => {
  const bytes = Uint8Array.from({ length: 70_001 }, (_, i) => (i * 31) % 256);
  expect(toBase64(bytes)).toBe(Buffer.from(bytes).toString("base64"));
  expect(fromBase64(toBase64(bytes))).toEqual(bytes);
});
