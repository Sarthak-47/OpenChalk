"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Icon } from "@/components/Icon";

/** Open a subject a classmate shared, or start one from an Anki deck. */
export function ImportSet() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function open(file: File) {
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/import", { method: "POST", body: file });
      const out = (await res.json().catch(() => ({}))) as { id?: string; cards?: boolean; error?: string };
      if (!res.ok || !out.id) throw new Error(out.error ?? "Could not open the file.");
      router.push(`/sets/${out.id}${out.cards ? "/cards" : ""}`);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <div>
      <label className={`btn ghost file-btn ${busy ? "busy" : ""}`}>
        {busy ? <span className="spinner" /> : <Icon name="upload" />} Open a shared subject or Anki deck
        <input
          type="file"
          accept=".openchalk,.apkg,.colpkg"
          disabled={busy}
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (f) void open(f);
          }}
        />
      </label>
      {error && <p className="notice bad small" role="alert" style={{ marginTop: 10 }}>{error}</p>}
    </div>
  );
}
