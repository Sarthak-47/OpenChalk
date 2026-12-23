"use client";

import Link from "next/link";
import { useState } from "react";
import { readNdjson } from "@/lib/client";
import { WEBSITE } from "@/lib/edition";

/** A button that runs a generation job and shows its progress. */
export function useGenerate<T>(setId: string) {
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState("");
  const [error, setError] = useState("");

  async function run(body: Record<string, unknown>): Promise<T | null> {
    setBusy(true);
    setError("");
    setProgress(WEBSITE ? "Starting…" : "Starting… (local models can take a while on long material)");
    try {
      const res = await fetch(`/api/sets/${setId}/generate`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      const result = await readNdjson<T>(res, (o) => setProgress(String(o.message ?? "")));
      setProgress("");
      return result;
    } catch (e) {
      setError((e as Error).message);
      setProgress("");
      return null;
    } finally {
      setBusy(false);
    }
  }

  const status = (
    <>
      {busy && progress && (
        <p className="notice small" aria-live="polite">
          <span className="spinner" /> {progress}
        </p>
      )}
      {error && <p className="notice bad small" role="alert">{error} {/reach|model|key|provider/i.test(error) && <Link href="/settings">Open Settings</Link>}</p>}
    </>
  );
  return { run, busy, status };
}
