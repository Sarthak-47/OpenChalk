"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Icon } from "./Icon";

interface Restored {
  createdAt: string;
  added: Partial<Record<string, number>>;
  deletedHere: { id: string; title: string }[];
  older: { id: string; title: string }[];
  rescheduled: number;
  skipped: number;
  error?: string;
}

const some = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function summary(r: Restored): string | null {
  const parts = [
    r.added.study_sets && some(r.added.study_sets, "subject"),
    r.added.sources && some(r.added.sources, "source"),
    r.added.cards && some(r.added.cards, "card"),
    r.added.reviews && some(r.added.reviews, "review"),
    r.added.tutor_messages && some(r.added.tutor_messages, "tutor message"),
  ].filter(Boolean);
  const day = new Date(r.createdAt).toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" });
  if (!parts.length && (r.deletedHere.length || r.older.length)) return null;
  return parts.length ? `Added ${parts.join(", ")} from your copy of ${day}.` : `Your copy of ${day} is joined. It had nothing new to add.`;
}

/** Pick a backup and join it into this library. Nothing already here is replaced by older work. */
export function RestoreBackup({ label }: { label: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState<{ file: File; result: Restored } | null>(null);

  async function restore(file: File, bringBack: string[] = []) {
    setBusy(true);
    setError("");
    try {
      const res = await fetch(`/api/backup${bringBack.length ? `?bringBack=${bringBack.map(encodeURIComponent).join(",")}` : ""}`, { method: "POST", body: file });
      const result = (await res.json().catch(() => ({}))) as Restored;
      if (!res.ok) throw new Error(result.error ?? "The backup could not be added.");
      setDone({ file, result });
      router.refresh();
    } catch (e) {
      setDone(null);
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const gone = done?.result.deletedHere ?? [];
  const older = done?.result.older ?? [];
  return (
    <div className="stack">
      <div>
        <label className={`btn ghost file-btn ${busy ? "busy" : ""}`}>
          {busy ? <span className="spinner" /> : <Icon name="upload" />} {label}
          <input
            type="file"
            accept=".openchalk-backup"
            disabled={busy}
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f) void restore(f);
            }}
          />
        </label>
      </div>
      {error && <p className="notice bad small" role="alert">{error}</p>}
      {done && (
        <div className="notice small stack" role="status">
          {summary(done.result) && <p>{summary(done.result)}</p>}
          {done.result.skipped > 0 && <p>{some(done.result.skipped, "item")} in the file could not be used.</p>}
          {gone.length > 0 && (
            <>
              <p>You deleted {gone.map((g) => g.title).join(", ")} here, so {gone.length === 1 ? "it was" : "they were"} left out.</p>
              <div><button disabled={busy} onClick={() => restore(done.file, gone.map((g) => g.id))}>
                Bring {gone.length === 1 ? "it" : "them"} back
              </button></div>
            </>
          )}
          {older.length > 0 && (
            <>
              <p>You have made these again since that copy, and the newer version was kept:</p>
              <div className="row">
                {older.map((o) => <button key={o.id} disabled={busy} onClick={() => restore(done.file, [o.id])}>Use the older {o.title}</button>)}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
