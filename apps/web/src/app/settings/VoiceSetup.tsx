"use client";

import { useCallback, useEffect, useState } from "react";
import type { Desktop } from "@/lib/desktop";

const mb = (bytes: number) => `${Math.max(1, Math.round(bytes / 1e6))} MB`;

/** In the desktop app: one download that lets the tutor speak naturally, listen, and turn recordings into text. */
export function VoiceSetup({ app }: { app: Desktop }) {
  const [s, setS] = useState<Awaited<ReturnType<Desktop["voice"]["status"]>> | null>(null);
  const [part, setPart] = useState<{ status: string; fraction: number }>({ status: "downloading", fraction: 0 });
  const [error, setError] = useState("");

  const look = useCallback(() => app.voice.status().then(setS, (e: Error) => setError(e.message)), [app]);
  useEffect(() => void look(), [look]);
  useEffect(() => app.voice.onProgress(setPart), [app]);
  // Opened again while a download runs: nobody here is waiting for its answer, so ask.
  const running = s?.state === "downloading";
  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => void look(), 3000);
    return () => clearInterval(t);
  }, [running, look]);

  async function install() {
    setError("");
    setPart({ status: "downloading", fraction: 0 });
    setS((x) => x && { ...x, state: "downloading" });
    const r = await app.voice.install().catch((e: Error) => ({ ok: false, error: e.message }));
    if (r.error) setError(r.error);
    await look();
  }

  const begun = s !== null && s.left < s.total;
  return (
    <section className="section stack" id="voice">
      <h2>Voice</h2>
      {s?.state === "ready" ? (
        <p className="muted">On. The tutor speaks with a natural voice, you can answer out loud, and lecture recordings become text. Everything stays on this computer.</p>
      ) : (
        <p className="muted">
          One download lets you talk to the tutor, gives it a more natural voice, and turns lecture recordings into text. It all runs on this
          computer: no sound leaves it.
        </p>
      )}
      {s?.state === "missing" && (
        <div className="row">
          <button className="primary" onClick={install}>{begun ? `Carry on (${mb(s.left)} left)` : `Download the voice (${mb(s.total)})`}</button>
        </div>
      )}
      {running && (
        <div className="row">
          <progress value={part.fraction} max={1} aria-label="Voice download" />
          <span role="status" className="nums">{part.fraction >= 0.98 ? "Setting it up…" : `${Math.floor(part.fraction * 100)}%`}</span>
          <button onClick={() => void app.voice.cancel()}>Stop</button>
        </div>
      )}
      {error && <p className="notice bad" role="alert">{error}</p>}
      {s && s.state !== "ready" && (
        <p className="small muted">
          The files come from their makers: Kokoro and Moonshine for the voice, and open-source packages from PyPI. Two of them, phonemizer and
          eSpeak NG, are under the GPL-3.0 licence.
        </p>
      )}
    </section>
  );
}
