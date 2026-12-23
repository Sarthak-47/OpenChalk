/** A model service said no. The status decides whether asking again can help. */
export class ModelError extends Error {
  constructor(message: string, readonly status: number, /** Seconds, when the service said. */ readonly retryAfter?: number) {
    super(message);
  }
}

const LONGEST = 65_000; // limits are counted per minute; a longer wait means the day's allowance is gone

/** How long to wait before asking again, or null to give up. */
export function pauseFor(e: unknown, tries: number, patient = false): number | null {
  if (!(e instanceof ModelError) || !(e.status === 429 || e.status >= 500)) return null;
  if (tries >= (patient ? 4 : 1)) return null;
  const ms = e.retryAfter ? e.retryAfter * 1000 : patient ? 3000 * 2 ** tries : 1500;
  return ms <= (patient ? LONGEST : 4000) ? ms + Math.random() * 500 : null;
}

export function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason);
    const stop = () => {
      clearTimeout(t);
      reject(signal!.reason);
    };
    const t = setTimeout(() => {
      signal?.removeEventListener("abort", stop);
      resolve();
    }, ms);
    signal?.addEventListener("abort", stop, { once: true });
  });
}
