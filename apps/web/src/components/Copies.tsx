"use client";

import { useEffect, useState } from "react";
import { postJson } from "@/lib/client";
import type { LibraryCopy } from "@/lib/db/types";

export interface LibraryState {
  whole: boolean;
  problem: string | null;
  copies: LibraryCopy[];
}

export function useLibraryState(): LibraryState | null {
  const [state, setState] = useState<LibraryState | null>(null);
  useEffect(() => {
    fetch("/api/library").then((r) => (r.ok ? r.json() : null)).then(setState, () => {});
  }, []);
  return state;
}

const many = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** Copies OpenChalk made by itself, each with a button to go back to it. */
export function Copies({ copies }: { copies: LibraryCopy[] }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function use(c: LibraryCopy, when: string) {
    if (!confirm(`Go back to the copy of ${when}? Work done after it will be gone from the app. Your library as it is now is set aside first, not deleted.`)) return;
    setBusy(true);
    setError("");
    try {
      await postJson("/api/library", { copy: c.name });
      location.reload(); // every page reads from the library, so start them all again
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <>
      <ul className="lines">
        {copies.map((c) => {
          const when = new Date(c.at).toLocaleString(undefined, { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });
          return (
            <li key={c.name} className="row">
              <span className="grow">{when} <span className="muted small">{many(c.subjects, "subject")}, {many(c.cards, "card")}</span></span>
              <button disabled={busy} onClick={() => use(c, when)}>Go back to this</button>
            </li>
          );
        })}
      </ul>
      {error && <p className="notice bad small" role="alert">{error}</p>}
    </>
  );
}
