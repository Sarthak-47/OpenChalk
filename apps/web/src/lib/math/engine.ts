import { engineUrl } from "../settings";

/**
 * Optional Python engine (services/engine): SymPy for symbolic checks, and
 * local speech. Every call degrades gracefully when it is not running.
 */

export async function engineHealth(): Promise<{ ok: boolean; stt: boolean; tts: boolean; sympy: boolean }> {
  try {
    const res = await fetch(`${engineUrl()}/health`, { signal: AbortSignal.timeout(1500) });
    if (!res.ok) return { ok: false, stt: false, tts: false, sympy: false };
    const body = (await res.json()) as { stt?: boolean; tts?: boolean; sympy?: boolean };
    return { ok: true, stt: Boolean(body.stt), tts: Boolean(body.tts), sympy: Boolean(body.sympy) };
  } catch {
    return { ok: false, stt: false, tts: false, sympy: false };
  }
}

/** True/false if SymPy could decide, null if the engine is unavailable or unsure. */
export async function symbolicEqual(a: string, b: string): Promise<boolean | null> {
  try {
    const res = await fetch(`${engineUrl()}/math/equivalent`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ a, b }),
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return null;
    const body = (await res.json()) as { equivalent: boolean | null };
    return body.equivalent;
  } catch {
    return null;
  }
}
