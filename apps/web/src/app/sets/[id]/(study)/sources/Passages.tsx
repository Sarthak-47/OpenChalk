"use client";

import { useEffect, useState } from "react";
import { postJson } from "@/lib/client";

interface Passage {
  id: string;
  locator: string;
  text: string;
}

/** The words OpenChalk took from a file, page by page, so a misheard or misread one can be put right. */
export function Passages({ srcId }: { srcId: string }) {
  const [list, setList] = useState<Passage[] | null>(null);
  const [edit, setEdit] = useState<{ id: string; text: string } | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    fetch(`/api/sources/${srcId}`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error())))
      .then((j: { passages: Passage[] }) => setList(j.passages))
      .catch(() => setError("The text could not be read. Try again."));
  }, [srcId]);

  async function save() {
    if (!edit) return;
    setError("");
    try {
      await postJson(`/api/sources/${srcId}`, { passage: edit.id, text: edit.text }, "PATCH");
      setList((l) => l && l.map((p) => (p.id === edit.id ? { ...p, text: edit.text.trim() } : p)));
      setEdit(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  return (
    <div className="stack small" style={{ flexBasis: "100%" }}>
      <p className="muted">This is what notes, cards and answers are made from. Correct a passage before you make them.</p>
      {!list && !error && <p><span className="spinner" /></p>}
      {error && <p className="notice bad" role="alert">{error}</p>}
      <ul className="lines" style={{ maxHeight: "60vh", overflowY: "auto" }} tabIndex={0} aria-label="Text of this source">
        {list?.map((p) => (
          <li key={p.id} className="stack tight">
            <div className="row between">
              <strong>{p.locator}</strong>
              {edit?.id !== p.id && <button className="ghost small" onClick={() => setEdit({ id: p.id, text: p.text })} aria-label={`Correct ${p.locator}`}>Correct</button>}
            </div>
            {edit?.id === p.id ? (
              <>
                <textarea rows={8} value={edit.text} onChange={(e) => setEdit({ id: p.id, text: e.target.value })} aria-label={`Text of ${p.locator}`} />
                <div className="row">
                  <button className="primary" disabled={!edit.text.trim()} onClick={() => void save()}>Save</button>
                  <button className="ghost" onClick={() => setEdit(null)}>Cancel</button>
                </div>
              </>
            ) : (
              <p style={{ whiteSpace: "pre-wrap" }}>{p.text}</p>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
