"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Icon } from "@/components/Icon";
import { browserSttAvailable, listenOnce, Mic } from "@/lib/live/mic";

const noSubscribe = () => () => {};

/** Speak instead of typing. Each finished sentence is handed over as text. */
export function Dictate({ local, onText, disabled, bare = false }: { /** Only the picture of a microphone. */ bare?: boolean; /** Speech-to-text runs on this computer. */ local: boolean; onText: (t: string) => void; disabled?: boolean }) {
  const browser = useSyncExternalStore(noSubscribe, browserSttAvailable, () => false);
  const [on, setOn] = useState(false);
  const [error, setError] = useState("");
  const stop = useRef<(() => void) | null>(null);
  const give = useRef(onText);
  useEffect(() => {
    give.current = onText;
  });
  useEffect(() => () => stop.current?.(), []);

  if (!local && !browser) return null;

  async function start() {
    setError("");
    if (local) {
      const mic = new Mic({
        onSpeechEnd: async (wav) => {
          const res = await fetch("/api/engine/stt", { method: "POST", headers: { "content-type": "audio/wav" }, body: wav }).catch(() => null);
          const text = res?.ok ? ((await res.json()) as { text: string }).text.trim() : "";
          if (text) give.current(text);
        },
      });
      try {
        await mic.start();
      } catch {
        setError("The microphone is blocked. Allow it in the address bar.");
        return;
      }
      stop.current = () => mic.stop();
      setOn(true);
      return;
    }
    const h = listenOnce(() => {}, setError);
    stop.current = h.stop;
    setOn(true);
    const text = await h.done;
    if (text) give.current(text);
    setOn(false);
  }

  return (
    <>
      <button
        type="button"
        className={`mic ${on ? "on" : ""}`}
        aria-label={bare ? (on ? "Stop listening" : "Speak your question") : undefined}
        title={bare ? "Speak your question" : undefined}
        disabled={disabled}
        onClick={() => {
          if (!on) return void start();
          stop.current?.();
          stop.current = null;
          setOn(false);
        }}
      >
        <Icon name="mic" /> {(on || !bare) && (on ? "Stop" : "Speak")}
      </button>
      {error && <span className="small bad-text">{error}</span>}
    </>
  );
}
