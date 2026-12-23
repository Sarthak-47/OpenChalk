/**
 * Checked maths on the website: the engine's own Python files, run in a worker
 * of their own. Python cannot be interrupted, so a question that takes too long
 * ends with that worker, and the next one gets a new one.
 */
export type Computed = { ok: true; latex: string; text: string; numbers: number[] } | { ok: false; error: string };
type Reply = { id?: number; ready?: boolean; ok?: boolean; value?: unknown; broken?: boolean; error?: string; memory?: number };

const START_MS = 90_000; // a slow line has about 12 MB to fetch the first time
const TIRED = 256 * 1024 * 1024; // WebAssembly never gives memory back: past this, start afresh

interface Python {
  worker: Worker;
  ready: Promise<void>;
}
let python: Python | null = null;
let failures = 0;
let last: Promise<unknown> = Promise.resolve();
let ids = 0;

function start(): Python {
  const worker = new Worker(new URL("../../../site/maths/worker.ts", import.meta.url), { type: "module" });
  const ready = new Promise<void>((resolve, reject) => {
    const late = setTimeout(() => reject(new Error("Python took too long to load.")), START_MS);
    worker.addEventListener("error", (e) => reject(new Error(e.message || "The maths worker did not start.")));
    worker.addEventListener("message", ({ data }: MessageEvent<Reply>) => {
      if (data.ready === undefined) return;
      clearTimeout(late);
      if (data.ready) resolve();
      else reject(new Error(data.error));
    });
  });
  const p = { worker, ready };
  ready.then(
    () => (failures = 0),
    (e: Error) => {
      failures++;
      console.error("Checked maths is not available:", e.message);
      drop(p);
    },
  );
  return p;
}

function drop(p: Python) {
  p.worker.terminate();
  if (python === p) python = null;
}

/** Begin loading, for a page that is about to need it. */
export function preloadMaths(): void {
  if (failures < 2) python ??= start();
}

/** One question at a time. Null when it could not be answered. */
function ask(job: "compute" | "equivalent", args: unknown[], ms: number): Promise<unknown> {
  const run = async () => {
    preloadMaths();
    const p = python;
    if (!p) return null;
    try {
      await p.ready;
    } catch {
      return null;
    }
    const id = ++ids;
    const reply = await new Promise<Reply>((resolve) => {
      const hear = ({ data }: MessageEvent<Reply>) => {
        if (data.id === id) done(data);
      };
      const late = setTimeout(() => done({ broken: true }), ms);
      const done = (r: Reply) => {
        clearTimeout(late);
        p.worker.removeEventListener("message", hear);
        resolve(r);
      };
      p.worker.addEventListener("message", hear);
      p.worker.postMessage({ id, job, args });
    });
    if (reply.broken || (reply.memory ?? 0) > TIRED) {
      drop(p);
      preloadMaths();
    }
    return reply.ok ? reply.value : null;
  };
  const answer = last.then(run, run);
  last = answer.catch(() => {});
  return answer;
}

/** The times are the engine's own (worker.py, main.py). */
export const compute = (steps: string[]) => ask("compute", [steps], 15_000) as Promise<Computed[] | null>;
export const symbolicEqual = (a: string, b: string) => ask("equivalent", [a, b], 4_000) as Promise<boolean | null>;

export const engineHealth = async () => ({ ok: false, stt: false, tts: false, sympy: failures < 2 });
export const NO_LOCAL_STT = "Recordings are transcribed on your own computer, which the website cannot do. Here, paste the transcript under Paste text.";
export async function transcribeRecording(): Promise<{ locator: string; text: string }[]> {
  throw new Error(NO_LOCAL_STT);
}
