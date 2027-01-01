import { BASE } from "../base";
import type { Case, Spec } from "./problems/types";
import type { SqlResult, SqlRun, SqlSteps, SqlTable, SqlValue } from "./sql";
import type { Problem, Trace } from "./trace";
import { PYTHON } from "./where";

/** The student's Python, in a worker. One job at a time; a program that never ends is stopped by ending the worker. */

export interface RunResult {
  ok: boolean;
  out: string;
  error?: Problem;
  cut?: "output";
}
export interface TestResult {
  ok: boolean;
  got?: string;
  note?: string;
  out?: string;
  error?: Problem;
}
export interface Growth {
  points: [number, number][];
  error?: Problem;
}
type Job =
  | { job: "run"; code: string; input?: string }
  | { job: "trace"; code: string; input?: string }
  | { job: "trace"; code: string; spec: Spec; test: Case }
  | { job: "test"; code: string; spec: Spec; tests: Case[] }
  | { job: "grow"; code: string; spec: Spec; make: string; sizes: number[]; most: number }
  | { job: "sql-test"; code: string; sets: { tables: SqlTable[]; out: SqlValue[][] }[]; cols: string[]; ordered: boolean }
  | { job: "sql-steps"; code: string; tables?: SqlTable[] }
  | { job: "sql-run"; code: string };
type Result<J> = J extends { job: "run" } ? RunResult : J extends { job: "trace" } ? Trace : J extends { job: "test" } ? { results: TestResult[] } : J extends { job: "sql-test" } ? { results: SqlResult[] } : J extends { job: "sql-steps" } ? SqlSteps : J extends { job: "sql-run" } ? SqlRun : Growth;

/** The program ran longer than it may. `test` is the one it was in. */
export class TooLong extends Error {
  constructor(public readonly test?: number) {
    super("This ran for too long, so it was stopped. A loop may never end: check that something in it changes until its condition fails.");
  }
}
export class Stopped extends Error {}

const LIMIT = { run: 10_000, trace: 12_000, test: 4_000, grow: 8_000, "sql-test": 12_000, "sql-steps": 12_000, "sql-run": 12_000 };
const START = 60_000;

interface Seat {
  worker: Worker;
  ready: Promise<void>;
  /** Loaded with the first program that asks for it. */
  numpy?: Promise<void>;
}
/** The program imports numpy. */
export const wantsNumpy = (code: string) => /^[ \t]*(?:from[ \t]+numpy\b|import[ \t][^#\n]*\bnumpy\b)/m.test(code);

function addNumpy(s: Seat): Promise<void> {
  return (s.numpy ??= new Promise<void>((resolve, reject) => {
    const end = (f: () => void) => {
      clearTimeout(late);
      s.worker.removeEventListener("message", hear);
      f();
    };
    const fail = () => end(() => {
      s.numpy = undefined; // the next run tries again
      reject(new Error("numpy could not be loaded. Check that you are online, then try again."));
    });
    const late = setTimeout(fail, START);
    const hear = (e: MessageEvent) => {
      if (e.data.numpy === true) end(resolve);
      if (e.data.numpy === false) fail();
    };
    s.worker.addEventListener("message", hear);
    s.worker.postMessage({ numpy: true });
  }));
}
let seat: Seat | null = null;
let busy: Promise<unknown> = Promise.resolve();
let stop: (() => void) | null = null;
let count = 0;

function open(): Seat {
  const worker = new Worker(`${BASE}code/worker.js?python=${encodeURIComponent(PYTHON)}`, { type: "module" });
  const ready = new Promise<void>((resolve, reject) => {
    const late = setTimeout(() => reject(new Error("Python took too long to start. Reload the page to try again.")), START);
    const end = (f: () => void) => {
      clearTimeout(late);
      f();
    };
    worker.addEventListener("message", (e) => {
      if (e.data.ready === true) end(resolve);
      if (e.data.ready === false) end(() => reject(new Error("Python could not start in this browser. Update the browser, or try another one.")));
    });
    worker.addEventListener("error", () => end(() => reject(new Error("Python could not be loaded. Check that you are online, then try again."))));
  });
  const s = { worker, ready };
  ready.catch(() => close(s));
  return s;
}
function close(s: Seat | null = seat) {
  s?.worker.terminate();
  if (s === seat) seat = null;
}

/** Loads Python ahead of the first run. Failing here is silent: the run will say so. */
export function warmUp(code = "") {
  seat ??= open();
  const s = seat;
  s.ready.then(() => (wantsNumpy(code) ? addNumpy(s) : undefined)).catch(() => {});
}

export function stopRunning() {
  stop?.();
}

export function runJob<J extends Job>(job: J): Promise<Result<J>> {
  const mine = busy.then(() => once(job));
  busy = mine.catch(() => {});
  return mine;
}

async function once<J extends Job>(job: J): Promise<Result<J>> {
  seat ??= open();
  const s = seat;
  await s.ready;
  if (!job.job.startsWith("sql") && wantsNumpy(job.code)) await addNumpy(s);
  const id = ++count;
  return new Promise<Result<J>>((resolve, reject) => {
    let at: number | undefined;
    const fail = (e: Error) => {
      end();
      close(s);
      warmUp(job.code); // the next run should not have to wait
      reject(e);
    };
    let timer = setTimeout(() => fail(new TooLong(at)), LIMIT[job.job]);
    const hear = ({ data }: MessageEvent) => {
      if (data.id !== id) return;
      if (data.at !== undefined) {
        // Each test has the whole time to itself.
        at = data.at;
        clearTimeout(timer);
        timer = setTimeout(() => fail(new TooLong(at)), LIMIT[job.job]);
      } else if (data.broken) fail(new Error("Python ran out of memory, so it was started again. The program may be keeping too much, or calling itself too deep."));
      else {
        end();
        resolve(JSON.parse(data.out));
      }
    };
    const end = () => {
      clearTimeout(timer);
      s.worker.removeEventListener("message", hear);
      stop = null;
    };
    stop = () => fail(new Stopped("Stopped."));
    s.worker.addEventListener("message", hear);
    s.worker.postMessage({ id, job: JSON.stringify(job) });
  });
}
