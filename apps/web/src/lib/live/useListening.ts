"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { browserSttAvailable, listenOnce, Mic } from "./mic";

const noSubscribe = () => () => {};

/** Speech as text, one piece at a time. On this computer where that is installed, otherwise by the browser. */
export function useListening({ local, keep = false, onText }: { /** Speech-to-text runs on this computer. */ local: boolean; /** Goes on after a pause, until it is stopped. */ keep?: boolean; onText: (t: string) => void }) {
  const browser = useSyncExternalStore(noSubscribe, browserSttAvailable, () => false);
  const [on, setOn] = useState(false);
  const [error, setError] = useState("");
  const halt = useRef<(() => void) | null>(null);
  const waiting = useRef(new Set<Promise<void>>());
  const run = useRef(0);
  const give = useRef(onText);
  useEffect(() => {
    give.current = onText;
  });

  const wait = (job: Promise<void>) => {
    waiting.current.add(job);
    void job.finally(() => waiting.current.delete(job));
  };

  const start = useCallback(async () => {
    const mine = ++run.current;
    halt.current?.();
    setError("");
    if (local) {
      const mic = new Mic({
        onSpeechEnd: (wav) =>
          wait(
            (async () => {
              const res = await fetch("/api/engine/stt", { method: "POST", headers: { "content-type": "audio/wav" }, body: wav }).catch(() => null);
              const text = res?.ok ? ((await res.json()) as { text: string }).text.trim() : "";
              if (text) give.current(text);
            })(),
          ),
      });
      halt.current = () => mic.finish();
      try {
        await mic.start();
      } catch {
        setError("The microphone is blocked. Allow it in the address bar.");
        return;
      }
      // Stopped while the browser was still asking for the microphone.
      if (run.current !== mine) return mic.stop();
      setOn(true);
      return;
    }
    setOn(true);
    wait(
      (async () => {
        let failed = false;
        do {
          const h = listenOnce(() => {}, (text) => {
            failed = true;
            setError(text);
          });
          halt.current = h.stop;
          const text = await h.done;
          if (text) give.current(text);
        } while (keep && !failed && run.current === mine);
        if (run.current === mine) setOn(false);
      })(),
    );
  }, [local, keep]);

  /** Resolves once the last words are in. */
  const stop = useCallback(async () => {
    run.current++;
    halt.current?.();
    halt.current = null;
    setOn(false);
    await Promise.all(waiting.current);
  }, []);

  useEffect(
    () => () => {
      run.current++;
      halt.current?.();
    },
    [],
  );

  return { can: local || browser, on, error, start, stop };
}
