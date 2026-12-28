"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Dictate } from "./Dictate";
import { Icon } from "./Icon";
import { postJson } from "@/lib/client";
import { shrinkPhoto } from "@/lib/photo";

/** Where a question is typed, spoken or photographed. */
export function Composer({ hint, onSend, busy = false, onStop, stt, extra, autoFocus = false, draft, send = "Ask" }: {
  hint: string;
  onSend: (text: string) => void | Promise<void>;
  busy?: boolean;
  onStop?: () => void;
  /** Speech-to-text runs on this computer. */
  stt: boolean;
  extra?: ReactNode;
  autoFocus?: boolean;
  /** Text to put back, after an answer failed. */
  draft?: string;
  send?: string;
}) {
  const [text, setText] = useState("");
  const [photo, setPhoto] = useState<string | null>(null);
  const [reading, setReading] = useState(false);
  const [error, setError] = useState("");
  const area = useRef<HTMLTextAreaElement>(null);
  const [put, setPut] = useState(draft);
  if (put !== draft) {
    setPut(draft);
    if (draft && !text) setText(draft);
  }
  // Not on a phone, where the keyboard would cover the page.
  useEffect(() => {
    if (autoFocus && matchMedia("(pointer: fine)").matches) area.current?.focus({ preventScroll: true });
  }, [autoFocus]);

  async function go() {
    if (busy || reading || (!text.trim() && !photo)) return;
    setError("");
    let message = text.trim();
    if (photo) {
      setReading(true);
      try {
        const seen = await postJson<{ text: string }>("/api/read", { image: photo });
        message = [message, seen.text].filter(Boolean).join("\n\n");
      } catch (e) {
        setError((e as Error).message);
        return;
      } finally {
        setReading(false);
      }
    }
    setText("");
    setPhoto(null);
    await onSend(message.slice(0, 4000));
  }

  return (
    <form className="composer" onSubmit={(e) => { e.preventDefault(); void go(); }}>
      {photo && (
        <div className="with small">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={photo} alt="Your photo" />
          <span className="grow muted">{reading ? "Reading your photo…" : "This photo goes with your question."}</span>
          <button type="button" className="ghost" disabled={reading} onClick={() => setPhoto(null)}>Remove</button>
        </div>
      )}
      <div className="bar">
        <label className="ib file-btn" title="Add a photo">
          <Icon name="camera" /><span className="sr-only">Add a photo</span>
          <input type="file" accept="image/*" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void shrinkPhoto(f).then(setPhoto, (x: Error) => setError(x.message)); }} />
        </label>
        {extra}
        <textarea
          ref={area} rows={1} value={text} placeholder={hint} aria-label={hint} title="Enter sends, Shift+Enter starts a new line" maxLength={4000}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void go(); } }}
        />
        <Dictate local={stt} bare disabled={busy} onText={(t) => setText((v) => (v ? `${v} ${t}` : t))} />
        {busy && onStop ? <button type="button" className="send" onClick={onStop}>Stop</button> : <button className="primary send" disabled={reading || busy || (!text.trim() && !photo)}>{reading && <span className="spinner" />} {send}</button>}
      </div>
      {error && <p className="notice bad small" role="alert" style={{ marginTop: 6 }}>{error}</p>}
    </form>
  );
}
