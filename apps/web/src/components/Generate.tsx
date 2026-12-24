"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useSyncExternalStore } from "react";
import { plainProblem, readNdjson } from "@/lib/client";
import { WEBSITE } from "@/lib/edition";

/**
 * Jobs live outside the pages, so one goes on while the student looks at
 * something else, and its page shows it when they come back.
 */
interface Job {
  busy: boolean;
  message: string;
  error: string;
  /** Something the student should know about the result. */
  warning: string;
  stop?: () => void;
  /** Which open page started it. */
  owner: symbol;
}

const jobs = new Map<string, Job>();
const listeners = new Set<() => void>();
const put = (key: string, job: Job) => {
  jobs.set(key, job);
  listeners.forEach((f) => f());
};
const subscribe = (f: () => void) => {
  listeners.add(f);
  return () => void listeners.delete(f);
};
const anyBusy = () => [...jobs.values()].some((j) => j.busy);

// The app's jobs end with its window. On the website a reload would lose one without a word.
if (WEBSITE && typeof window !== "undefined") window.addEventListener("beforeunload", (e) => { if (anyBusy()) e.preventDefault(); });

/** A button that runs a generation job and shows its progress. `page` names what is made here. */
export function useGenerate<T>(setId: string, page: string) {
  const key = `${setId}:${page}`;
  const me = useRef(Symbol(page));
  const job = useSyncExternalStore(subscribe, useCallback(() => jobs.get(key), [key]), () => undefined);
  const busy = job?.busy ?? false;

  // Started before this page was opened: fetch the result once it is there.
  const watched = useRef(false);
  useEffect(() => {
    if (job?.busy && job.owner !== me.current) watched.current = true;
    else if (watched.current && job && !job.busy) {
      watched.current = false;
      if (!job.error && !anyBusy()) location.reload();
    }
  }, [job]);

  async function run(body: Record<string, unknown>): Promise<T | null> {
    if (jobs.get(key)?.busy) return null;
    const ctrl = new AbortController();
    const base = { owner: me.current, error: "", warning: "" };
    let warning = "";
    put(key, { ...base, busy: true, message: WEBSITE ? "Starting…" : "Starting… (local models can take a while on long material)", stop: () => ctrl.abort() });
    try {
      const res = await fetch(`/api/sets/${setId}/generate`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
        signal: ctrl.signal,
      });
      const result = await readNdjson<T>(res, (o) => {
        if (o.type === "warning") warning = String(o.message ?? "");
        else put(key, { ...jobs.get(key)!, message: String(o.message ?? "") });
      });
      put(key, { ...base, busy: false, message: "", warning });
      return result;
    } catch (e) {
      put(key, { ...base, busy: false, message: "", error: ctrl.signal.aborted ? "" : plainProblem(e), warning: ctrl.signal.aborted ? "Stopped." : "" });
      return null;
    }
  }

  const status = (
    <>
      {busy && job?.message && (
        <div className="notice small row">
          <span className="grow" aria-live="polite"><span className="spinner" /> {job.message}</span>
          <button className="ghost small" onClick={job.stop}>Stop</button>
        </div>
      )}
      {job?.warning && <p className="notice warn small" role="status">{job.warning}</p>}
      {job?.error && <p className="notice bad small" role="alert">{job.error} {/reach|model|key|provider|credit/i.test(job.error) && <Link href="/settings">Open Settings</Link>}</p>}
    </>
  );
  return { run, busy, status };
}
