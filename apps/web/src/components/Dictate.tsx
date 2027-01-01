"use client";

import { Icon } from "@/components/Icon";
import { useListening } from "@/lib/live/useListening";

/** Speak instead of typing. Each finished sentence is handed over as text. */
export function Dictate({ local, onText, disabled, bare = false }: { /** Only the picture of a microphone. */ bare?: boolean; /** Speech-to-text runs on this computer. */ local: boolean; onText: (t: string) => void; disabled?: boolean }) {
  const { can, on, error, start, stop } = useListening({ local, onText });
  if (!can) return null;
  return (
    <>
      <button
        type="button"
        className={`mic ${on ? "on" : ""}`}
        aria-label={bare ? (on ? "Stop listening" : "Speak your question") : undefined}
        title={bare ? "Speak your question" : undefined}
        disabled={disabled}
        onClick={() => void (on ? stop() : start())}
      >
        <Icon name="mic" /> {(on || !bare) && (on ? "Stop" : "Speak")}
      </button>
      {error && <span className="small bad-text">{error}</span>}
    </>
  );
}
