"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { postJson } from "@/lib/client";

export function NewSetForm() {
  const router = useRouter();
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
      router.push(`/sets/${set.id}`);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <form className="card row" onSubmit={create}>
      <div style={{ flex: 2, minWidth: 200 }}>
        <label htmlFor="title">New study set</label>
        <input id="title" placeholder="e.g. Strength of Materials — Unit 2" value={title} onChange={(e) => setTitle(e.target.value)} />
      </div>
      <div style={{ flex: 1, minWidth: 160 }}>
        <label htmlFor="subject">Branch or course (optional)</label>
        <input id="subject" placeholder="e.g. Mechanical, sem 3" value={subject} onChange={(e) => setSubject(e.target.value)} />
      </div>
      <button className="primary" disabled={busy || !title.trim()} style={{ alignSelf: "flex-end" }}>
        {busy ? <span className="spinner" /> : null} Create
      </button>
      {error && <p className="notice bad" style={{ width: "100%" }}>{error}</p>}
    </form>
  );
}
