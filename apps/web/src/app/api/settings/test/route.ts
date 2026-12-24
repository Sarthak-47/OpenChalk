import { getDb } from "@/lib/db";
import { chat } from "@/lib/llm/providers";
import { getProviderConfig } from "@/lib/settings";

/** Send a tiny prompt to the saved model and report how long it took. */
export async function POST() {
  const cfg = getProviderConfig(getDb());
  const t0 = Date.now();
  try {
    const reply = await chat(cfg, [{ role: "user", content: "Reply with exactly: OpenChalk ready" }], { signal: AbortSignal.timeout(120_000) });
    if (!reply.trim()) return Response.json({ ok: false, error: "The model answered with nothing at all. Choose another model.", ms: Date.now() - t0 });
    return Response.json({ ok: true, reply: reply.slice(0, 200), ms: Date.now() - t0 });
  } catch (e) {
    return Response.json({ ok: false, error: (e as Error).message, ms: Date.now() - t0 });
  }
}
