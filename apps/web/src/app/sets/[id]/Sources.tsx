"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { readNdjson } from "@/lib/client";
import { Recorder } from "./Recorder";

interface Src {
  id: string;
  name: string;
  kind: string;
  chunks: number;
}

const ICON: Record<string, string> = { pdf: "PDF", pptx: "Slides", docx: "Word", image: "Image", text: "Text", web: "Web", youtube: "YouTube", audio: "Recording" };

export function Sources({ setId, initial }: { setId: string; initial: Src[] }) {
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const [log, setLog] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [text, setText] = useState("");
  const [title, setTitle] = useState("");
  const [url, setUrl] = useState("");
  const [drag, setDrag] = useState(false);

  async function upload(files: File[], pasted?: { text: string; title: string }, link?: string): Promise<boolean> {
    if (!files.length && !pasted?.text && !link) return false;
    setBusy(true);
    setLog([]);
    const form = new FormData();
    files.forEach((f) => form.append("files", f));
    if (pasted) {
      form.append("text", pasted.text);
      form.append("title", pasted.title);
    }
    if (link) form.append("url", link);
    try {
      const res = await fetch(`/api/sets/${setId}/sources`, { method: "POST", body: form });
      const result = await readNdjson<{ added: unknown[]; failed: { name: string; error: string }[] }>(res, (o) =>
        setLog((l) => [...l, String(o.message)]),
      );
      if (result.failed.length === 0) setLog((l) => [...l, "Done."]);
      setText("");
      setTitle("");
      setUrl("");
      router.refresh();
      return result.failed.length === 0;
    } catch (e) {
      setLog((l) => [...l, `Error: ${(e as Error).message}`]);
      return false;
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  async function remove(id: string) {
    if (!confirm("Remove this source and everything indexed from it?")) return;
    await fetch(`/api/sources/${id}`, { method: "DELETE" });
    router.refresh();
  }

  return (
    <section className="stack">
      <div
        className="card stack"
        onDragOver={(e) => {
          e.preventDefault();
          setDrag(true);
        }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDrag(false);
          upload(Array.from(e.dataTransfer.files));
        }}
        style={drag ? { borderColor: "var(--accent)", background: "var(--accent-soft)" } : undefined}
      >
        <h2>Add material</h2>
        <p className="muted small">
          Lecture PDFs (scanned ones too), slides (.pptx, speaker notes included), Word files, photos of handwritten notes or the board,
          lecture recordings (audio or video, transcribed on this computer), and text. Drop files here or choose them.
        </p>
        <div className="row">
          <input
            ref={fileRef}
            type="file"
            multiple
            accept=".pdf,.pptx,.docx,.txt,.md,.tex,.csv,image/*,audio/*,video/*,.mkv"
            onChange={(e) => upload(Array.from(e.target.files ?? []))}
            disabled={busy}
            style={{ maxWidth: 360 }}
          />
          {busy && <span className="spinner" />}
        </div>
        <form
          className="row"
          onSubmit={(e) => {
            e.preventDefault();
            upload([], undefined, url.trim());
          }}
        >
          <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="Or add a link: a web page, a PDF link, or a YouTube lecture" style={{ flex: 1 }} disabled={busy} aria-label="Link to add" />
          <button disabled={busy || !url.trim()}>Add link</button>
        </form>
        <Recorder setId={setId} busy={busy} onAdd={(f) => upload([f])} />
        <details>
          <summary className="small">Paste text instead</summary>
          <div className="stack" style={{ marginTop: 8 }}>
            <input placeholder="Title, e.g. Class notes 12 Sept" value={title} onChange={(e) => setTitle(e.target.value)} />
            <textarea placeholder="Paste notes, a problem set, a syllabus…" value={text} onChange={(e) => setText(e.target.value)} />
            <button className="primary" disabled={busy || !text.trim()} onClick={() => upload([], { text, title })}>Add text</button>
          </div>
        </details>
        {log.length > 0 && (
          <div className="notice small" aria-live="polite">
            {log.map((l, i) => <div key={i}>{l}</div>)}
          </div>
        )}
      </div>

      <div className="card stack">
        <h2>Sources ({initial.length})</h2>
        {initial.length === 0 ? (
          <div className="empty">Nothing here yet. Add your lecture notes to get started.</div>
        ) : (
          <ul style={{ listStyle: "none", padding: 0, margin: 0 }}>
            {initial.map((s) => (
              <li key={s.id} className="row between" style={{ padding: "8px 0", borderBottom: "1px solid var(--line)" }}>
                <span>
                  <span className="badge">{ICON[s.kind] ?? s.kind}</span> {s.name} <span className="muted small">· {s.chunks} passages</span>
                </span>
                <button className="ghost danger small" onClick={() => remove(s.id)} aria-label={`Remove ${s.name}`}>Remove</button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
