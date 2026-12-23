"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Icon } from "@/components/Icon";
import { postJson } from "@/lib/client";

export function NewSetForm({ first }: { first: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(first);
  const [title, setTitle] = useState("");
  const [subject, setSubject] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function create(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) return;
    setBusy(true);
    setError("");
    try {
      const set = await postJson<{ id: string }>("/api/sets", { title, subject });
      router.push(`/sets/${set.id}/sources`);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  if (!open) return <button onClick={() => setOpen(true)}><Icon name="plus" /> Add a subject</button>;
  return (
    <form onSubmit={create}>
      <div className="field">
        <label htmlFor="title">Subject or topic</label>
        <input id="title" placeholder="e.g. Strength of Materials, Unit 2" value={title} onChange={(e) => setTitle(e.target.value)} autoFocus={!first} />
      </div>
      <div className="field">
        <label htmlFor="subject">Branch or course (optional)</label>
        <input id="subject" placeholder="e.g. Mechanical, sem 3" value={subject} onChange={(e) => setSubject(e.target.value)} />
      </div>
      <div className="actions">
        <button className="primary" disabled={busy || !title.trim()}>{busy && <span className="spinner" />} Create</button>
        {!first && <button type="button" className="ghost" onClick={() => setOpen(false)}>Cancel</button>}
      </div>
      {error && <p className="notice bad small" role="alert" style={{ marginTop: 14 }}>{error}</p>}
    </form>
  );
}
