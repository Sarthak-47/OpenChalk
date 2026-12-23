"use client";

import { useState } from "react";
import { Icon } from "@/components/Icon";
import { FolderCopies } from "@/components/KeepSafe";
import { RestoreBackup } from "@/components/RestoreBackup";
import { download } from "@/lib/client";
import { useDesktop } from "@/lib/desktop";

/** Take the whole library somewhere else, or bring it back. */
export function YourData() {
  const app = useDesktop();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ bad: boolean; text: string } | null>(null);

  async function save() {
    setBusy(true);
    setNote(null);
    try {
      const res = await fetch("/api/backup");
      if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? "The copy could not be made.");
      const left = Number(res.headers.get("x-left-out") ?? 0);
      download(`OpenChalk ${new Date().toISOString().slice(0, 10)}.openchalk-backup`, await res.blob());
      dispatchEvent(new Event("openchalk-copied"));
      if (left) setNote({ bad: true, text: `${left} damaged ${left === 1 ? "item" : "items"} could not be saved in the copy. Everything else is in it.` });
      else setNote({ bad: false, text: "Your copy is in your downloads. Keep another somewhere other than this computer." });
    } catch (e) {
      setNote({ bad: true, text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="section stack">
      <h2>Your data</h2>
      <FolderCopies />
      <p className="muted">
        One file holds every subject, card, review and tutor chat. Use it as a backup, or to carry on with your work on another device.
        Adding a copy joins it with what is here, and newer work stays.
      </p>
      <div className="row">
        <button onClick={save} disabled={busy}>{busy ? <span className="spinner" /> : <Icon name="download" />} Save a copy</button>
        {app && <button className="ghost" onClick={() => void app.openLibrary()}>Open my library folder</button>}
      </div>
      {note && <p className={`notice small ${note.bad ? "bad" : ""}`} role="status">{note.text}</p>}
      {app && <p className="small muted">The folder also has a copy from each of the last days you used OpenChalk, under “copies”.</p>}
      <RestoreBackup label="Add a saved copy" />
      <p className="small muted">Your API key and podcast recordings are not in the file. Anyone who has the file can read your notes in it.</p>
    </section>
  );
}
