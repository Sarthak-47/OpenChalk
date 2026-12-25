"use client";

import { HERE } from "@/lib/edition";
import { useCallback, useEffect, useRef, useState } from "react";
import { Icon } from "@/components/Icon";
import { deleteRecording, LectureRecorder, markAdded, recordingFile, savedRecordings, type RecordingMeta } from "@/lib/live/recordings";

const clock = (s: number) => {
  const mmss = `${String(Math.floor((s % 3600) / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
  return s >= 3600 ? `${Math.floor(s / 3600)}:${mmss}` : mmss;
};

/** Record a lecture, then add it as a source. `onAdd` resolves true once it is safely in the study set. */
export function Recorder({ setId, busy, onAdd }: { setId: string; busy: boolean; onAdd: (file: File) => Promise<boolean> }) {
  const rec = useRef<LectureRecorder | null>(null);
  const [state, setState] = useState<"idle" | "recording" | "paused" | "saving">("idle");
  const [seconds, setSeconds] = useState(0);
  const [title, setTitle] = useState("");
  const [problem, setProblem] = useState("");
  const [saved, setSaved] = useState<RecordingMeta[]>([]);
  const active = state === "recording" || state === "paused";

  const refresh = useCallback(() => savedRecordings(setId).then(setSaved).catch(() => {}), [setId]);
  useEffect(() => {
    void refresh();
    return () => {
      // Leaving the page keeps the recording: it shows up as unfinished next time.
      void rec.current?.stop();
    };
  }, [refresh]);

  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => setSeconds(rec.current?.seconds ?? 0), 500);
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    // A link to another page of the app is no reload, so the browser would not ask.
    const link = (e: MouseEvent) => {
      const a = (e.target as Element | null)?.closest?.("a[href]");
      if (!a || a.getAttribute("target") === "_blank" || a.hasAttribute("download") || e.ctrlKey || e.metaKey || e.shiftKey) return;
      if (confirm("Stop recording? What was recorded so far is kept and waits for you in Sources, but the rest of the lecture will be missing.")) return;
      e.preventDefault();
      e.stopPropagation();
    };
    document.addEventListener("click", link, true);
    return () => {
      clearInterval(t);
      document.removeEventListener("click", link, true);
      window.removeEventListener("beforeunload", warn);
    };
  }, [active]);

  async function start() {
    setProblem("");
    const name = title.trim() || `Lecture ${new Date().toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}`;
    const r = new LectureRecorder(setId, name, setProblem);
    try {
      await r.start();
      rec.current = r;
      setSeconds(0);
      setState("recording");
    } catch (e) {
      const err = e as Error;
      setProblem(
        err.name === "NotAllowedError" ? "Allow the microphone for this page in your browser, then try again."
        : err.name === "NotFoundError" ? "No microphone found. Plug one in and try again."
        : `Could not start recording: ${err.message}`,
      );
    }
  }

  async function add(m: RecordingMeta) {
    if (await onAdd(await recordingFile(m))) await markAdded(m);
    await refresh();
  }

  async function finish() {
    setState("saving");
    const m = await rec.current!.stop();
    rec.current = null;
    setTitle("");
    setState("idle");
    await add(m);
  }

  async function remove(m: RecordingMeta) {
    if (!confirm(`Delete the audio of “${m.title}”? It cannot be recovered.`)) return;
    await deleteRecording(m.id);
    await refresh();
  }

  async function download(m: RecordingMeta) {
    const f = await recordingFile(m);
    const a = document.createElement("a");
    a.href = URL.createObjectURL(f);
    a.download = f.name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
  }

  return (
    <div className="stack tight">
      <label htmlFor="lecture">Record a lecture</label>
      <div className="row">
        {!active ? (
          <>
            <input value={title} onChange={(e) => setTitle(e.target.value)} id="lecture" className="grow" placeholder="Title (optional), e.g. Unit 3, lecture 2" disabled={busy || state === "saving"} />
            <button onClick={start} disabled={busy || state === "saving"}><Icon name="record" /> Record</button>
          </>
        ) : (
          <>
            <span className={`badge nums ${state === "paused" ? "warn" : "bad"}`} role="timer">{state === "paused" ? "Paused" : "Recording"} {clock(seconds)}</span>
            <button
              onClick={() => {
                if (state === "recording") rec.current?.pause();
                else rec.current?.resume();
                setState(state === "recording" ? "paused" : "recording");
              }}
            >
              {state === "paused" ? "Resume" : "Pause"}
            </button>
            <button className="primary" onClick={finish}>Stop and add</button>
            <span className="muted small">Saved {HERE} every few seconds. Ask your lecturer before recording.</span>
          </>
        )}
      </div>
      {problem && <p className="notice bad small" role="alert">{problem}</p>}
      {!busy && state === "idle" && saved.filter((m) => !m.added).map((m) => (
        <div key={m.id} className="notice warn small row">
          <span className="grow">
            “{m.title}” ({clock(m.seconds)}, {new Date(m.startedAt).toLocaleString()}) was recorded but not added yet.
          </span>
          <button onClick={() => add(m)}>Add it</button>
          <button onClick={() => download(m)}>Download audio</button>
          <button className="ghost danger" onClick={() => remove(m)}>Delete</button>
        </div>
      ))}
      {!busy && state === "idle" && saved.some((m) => m.added) && (
        <details>
          <summary>Audio of lectures you recorded</summary>
          <ul className="lines">
            {saved.filter((m) => m.added).map((m) => (
              <li key={m.id} className="row small">
                <span className="grow">{m.title} <span className="muted">{clock(m.seconds)}, {new Date(m.startedAt).toLocaleDateString()}</span></span>
                <button className="ghost" onClick={() => download(m)}>Download</button>
                <button className="ghost danger" onClick={() => remove(m)}>Delete the audio</button>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
