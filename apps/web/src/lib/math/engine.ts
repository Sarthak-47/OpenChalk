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

export const NO_LOCAL_STT = process.env.OPENCHALK_DESKTOP
  ? "Turning a recording into text needs the voice download. Get it once in Settings, under Voice, then add the recording again. Or paste the transcript under Paste text."
  : "Lecture recordings are transcribed on this computer by the OpenChalk engine with its speech model, which is not set up yet. " +
    "Start the engine and add the Moonshine model (see the README, \"Turn on checked maths and the private voice\"), or paste the transcript under Paste text.";

/**
 * Transcribe a lecture recording on this computer. Returns timestamped
 * passages; reports progress as a fraction of the recording done.
 */
export async function transcribeRecording(
  name: string,
  bytes: Uint8Array,
  onProgress: (fraction: number) => void = () => {},
  signal?: AbortSignal,
): Promise<{ locator: string; text: string }[]> {
  let res: Response;
  try {
    res = await fetch(`${engineUrl()}/transcribe?name=${encodeURIComponent(name)}`, {
      method: "POST",
      headers: { "content-type": "application/octet-stream" },
      body: bytes as unknown as BodyInit,
      signal,
    });
  } catch (e) {
    if ((e as Error).name === "AbortError") throw e;
    throw new Error(NO_LOCAL_STT);
  }
  // 503: no speech model. 404: an older engine without recording support.
  if (res.status === 503 || res.status === 404) throw new Error(NO_LOCAL_STT);
  if (!res.ok || !res.body) {
    const detail = await res.json().catch(() => ({}) as { detail?: string });
    throw new Error((detail as { detail?: string }).detail ?? `The engine could not transcribe this file (${res.status}).`);
  }
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buf = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += value;
    let nl: number;
    while ((nl = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (!line) continue;
      const ev = JSON.parse(line) as { type: string; fraction?: number; segments?: { locator: string; text: string }[]; error?: string };
      if (ev.type === "progress") onProgress(ev.fraction ?? 0);
      else if (ev.type === "error") throw new Error(ev.error ?? "Transcription failed.");
      else if (ev.type === "done") return ev.segments ?? [];
    }
  }
  throw new Error("The engine stopped before finishing the transcript.");
}

export type Computed = { ok: true; latex: string; text: string; numbers: number[] } | { ok: false; error: string };

/** Work out steps exactly with SymPy. Null when the engine is not running. */
export async function compute(steps: string[]): Promise<Computed[] | null> {
  try {
    const res = await fetch(`${engineUrl()}/math/compute`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ steps }),
      signal: AbortSignal.timeout(45_000),
    });
    if (!res.ok) return null;
    return ((await res.json()) as { results: Computed[] }).results;
  } catch {
    return null;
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
