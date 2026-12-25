"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { Icon, type IconName } from "@/components/Icon";
import { postJson, readNdjson } from "@/lib/client";
import { youtubeId } from "@/lib/ingest/youtube";
import { Passages } from "./Passages";
import { Recorder } from "./Recorder";

interface Src {
  id: string;
  name: string;
  kind: string;
  chunks: number;
  paper: boolean;
}

const KIND: Record<string, string> = { pdf: "PDF", pptx: "Slides", docx: "Word", image: "Image", text: "Text", web: "Web", youtube: "YouTube", audio: "Recording" };
const ICON: Record<string, IconName> = { pdf: "test", pptx: "live", image: "camera", web: "sources", youtube: "play", audio: "mic" };

export function Sources({ setId, initial }: { setId: string; initial: Src[] }) {
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const [log, setLog] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [text, setText] = useState("");
  const [title, setTitle] = useState("");
  const [url, setUrl] = useState("");
  const [drag, setDrag] = useState(false);
  /** A video whose captions YouTube keeps to itself. */
  const [video, setVideo] = useState("");
  const [said, setSaid] = useState("");
  const [reading, setReading] = useState<string | null>(null);

  async function upload(files: File[], pasted?: { text: string; title: string }, link?: string): Promise<boolean> {
    if (busy || (!files.length && !pasted?.text && !link)) return false;
    const big = files.filter((f) => f.size > 200 * 1024 * 1024);
    if (big.length) {
      setLog([`${big.map((f) => f.name).join(", ")}: larger than 200 MB. Split it, or add the parts you need.`]);
      return false;
    }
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
      else if (link && youtubeId(link)) setVideo(link);
      else if (link) setLog((l) => [...l, "Your link is still in the box, so you can correct it."]);
      if (pasted) {
        setText("");
        setTitle("");
        setSaid("");
        setVideo("");
      }
      if (link && result.failed.length === 0) setUrl("");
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
    try {
      const res = await fetch(`/api/sources/${id}`, { method: "DELETE" });
      if (!res.ok) throw new Error();
      router.refresh();
    } catch {
      setLog(["The source could not be removed. Check that OpenChalk is still running and try again."]);
    }
  }

  async function markPaper(id: string, paper: boolean) {
    try {
      await postJson(`/api/sources/${id}`, { paper }, "PATCH");
      router.refresh();
    } catch (e) {
      setLog([`That change was not saved: ${(e as Error).message}`]);
    }
  }

  return (
    <div className="read">
      {initial.length > 0 && (
        <ul className="lines" style={{ marginBottom: 34 }}>
          {initial.map((s) => (
            <li key={s.id} className="row source-row" style={{ flexWrap: "wrap" }}>
              <Icon name={ICON[s.kind] ?? "notes"} />
              <span className="grow">{s.name} <span className="muted small">{KIND[s.kind] ?? s.kind}, {s.chunks} passage{s.chunks === 1 ? "" : "s"}</span></span>
              <label className="check small">
                <input type="checkbox" checked={s.paper} onChange={(e) => markPaper(s.id, e.target.checked)} /> Past paper
              </label>
              <button className="ghost small" aria-expanded={reading === s.id} onClick={() => setReading(reading === s.id ? null : s.id)} aria-label={`Text of ${s.name}`}>{reading === s.id ? "Close" : "Text"}</button>
              <button className="ghost danger small" onClick={() => remove(s.id)} aria-label={`Remove ${s.name}`}>Remove</button>
              {reading === s.id && <Passages srcId={s.id} />}
            </li>
          ))}
        </ul>
      )}

      {initial.some((s) => s.paper) && (
        <p className="notice small" style={{ marginBottom: 34 }}>
          Past papers feed your <Link href={`/sets/${setId}/map`}>exam map</Link>. Notes and flashcards come from your other sources.
        </p>
      )}

      <section className="stack">
        <label
          className="empty drop"
          data-over={drag || undefined}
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
        >
          <Icon name="upload" />
          <strong>{busy ? "Reading your material…" : "Drop files here, or click to choose"}</strong>
          <span className="muted">PDFs (scanned too), PowerPoint, Word, photos of handwritten notes, lecture audio or video, and text</span>
          <input
            ref={fileRef}
            type="file"
            multiple
            accept=".pdf,.pptx,.docx,.txt,.md,.tex,.csv,image/*,audio/*,video/*,.mkv"
            onChange={(e) => upload(Array.from(e.target.files ?? []))}
            disabled={busy}
          />
        </label>
        {log.length > 0 && (
          <div className="notice small" aria-live="polite">
            {log.map((l, i) => <div key={i}>{busy && i === log.length - 1 && <span className="spinner" />} {l}</div>)}
          </div>
        )}

        <div>
          <label htmlFor="link">A link</label>
          <form
            className="row"
            onSubmit={(e) => {
              e.preventDefault();
              upload([], undefined, url.trim());
            }}
          >
            <input id="link" className="grow" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="A web page, a PDF link or a YouTube lecture" disabled={busy} />
            <button disabled={busy || !url.trim()}>Add link</button>
          </form>
          {video && (
            <div className="notice stack" style={{ marginTop: 12 }}>
              <strong>Add this video by copying its transcript</strong>
              <ol className="small" style={{ margin: 0, paddingLeft: 20 }}>
                <li><a href={video} target="_blank" rel="noreferrer">Open the video</a>, open its description and choose <em>Show transcript</em>.</li>
                <li>Click in the transcript, select it all and copy it. The times may stay in.</li>
                <li>Paste it here.</li>
              </ol>
              <textarea aria-label="Transcript" placeholder="0:00 Welcome to this lecture…" value={said} onChange={(e) => setSaid(e.target.value)} />
              <div className="row">
                <button className="primary" disabled={busy || !said.trim()} onClick={() => void upload([], { text: said, title: title.trim() || "YouTube lecture" }).then((ok) => ok && setUrl(""))}>Add transcript</button>
                <button className="ghost" onClick={() => setVideo("")}>Cancel</button>
              </div>
            </div>
          )}
        </div>
        <Recorder setId={setId} busy={busy} onAdd={(f) => upload([f])} />
        <details>
          <summary>Paste text instead</summary>
          <div className="stack" style={{ marginTop: 12 }}>
            <input placeholder="Title, e.g. Class notes 12 Sept" aria-label="Title" value={title} onChange={(e) => setTitle(e.target.value)} />
            <textarea placeholder="Paste notes, a problem set or a syllabus" aria-label="Text" value={text} onChange={(e) => setText(e.target.value)} />
            <button disabled={busy || !text.trim()} onClick={() => upload([], { text, title })}>Add text</button>
          </div>
        </details>
      </section>
    </div>
  );
}
