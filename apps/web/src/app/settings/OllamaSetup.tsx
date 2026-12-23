"use client";

import { useCallback, useEffect, useEffectEvent, useState } from "react";
import type { Desktop, OllamaStatus } from "@/lib/desktop";

/** In the desktop app: what is missing before a model can run here, and one button for the next step. */
export function OllamaSetup({ app, onChange }: { app: Desktop; onChange: (model?: string) => void }) {
  const [s, setS] = useState<OllamaStatus | null>(null);
  const [part, setPart] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const look = useCallback(() => app.ollama.status().then(setS, (e: Error) => setError(e.message)), [app]);
  useEffect(() => void look(), [look]);
  useEffect(() => app.ollama.onProgress((p) => setPart(p.fraction)), [app]);

  // It may be starting, or being installed: notice when it is there, without a click.
  const waiting = s !== null && s.state !== "ready" && s.state !== "no-models";
  const ready = s?.state === "ready";
  useEffect(() => {
    if (!waiting) return;
    const t = setInterval(() => void look(), 4000);
    return () => clearInterval(t);
  }, [waiting, look]);
  const tell = useEffectEvent(() => onChange());
  useEffect(() => {
    if (ready) tell();
  }, [ready]);

  const go = (work: () => Promise<unknown>) => async () => {
    setBusy(true);
    setError("");
    await work().catch((e: Error) => setError(e.message));
    await look();
    setBusy(false);
  };

  async function download(model: string) {
    setPart(0);
    const r = await app.ollama.pull(model);
    setPart(null);
    if (r.ok) onChange(model);
    else if (r.error) setError(r.error);
  }

  const again = <button disabled={busy} onClick={go(async () => onChange())}>Check again</button>;
  const pick = s?.suggestion;
  return (
    <div className="notice small stack">
      {!s && !error && <p><span className="spinner" /> Looking for Ollama</p>}
      {s?.state === "not-installed" && (
        <>
          <p><strong>Ollama runs the model on this computer.</strong> It is a free program from another project. Install it, open it, and come back here.</p>
          <div className="row"><button className="primary" onClick={() => void app.ollama.openDownloadPage()}>Get Ollama</button>{again}</div>
        </>
      )}
      {s?.state === "not-running" && (
        <>
          <p><strong>Ollama is not running.</strong></p>
          <div className="row"><button className="primary" disabled={busy} onClick={go(async () => { await app.ollama.start(); onChange(); })}>{busy && <span className="spinner" />} Start Ollama</button>{again}</div>
        </>
      )}
      {s?.state === "port-conflict" && (
        <>
          <p>Another program is using the address Ollama needs ({s.url}). Close that program, then check again.</p>
          <div>{again}</div>
        </>
      )}
      {s?.state === "not-responding" && (
        <>
          <p><span className="spinner" /> Ollama is open but does not answer yet. If this stays, quit it from the icons beside the clock, open it again, then check again.</p>
          <div>{again}</div>
        </>
      )}
      {(s?.state === "no-models" || s?.state === "ready") && pick && (
        <>
          <p>
            <strong>{pick.model ? `${pick.model} suits this computer.` : "Ollama is ready."}</strong> {pick.why}
          </p>
          {part !== null ? (
            <div className="row">
              <progress value={part} max={1} aria-label="Download" /> <span role="status">{Math.round(part * 100)}%</span>
              <button onClick={() => void app.ollama.cancel()}>Stop</button>
            </div>
          ) : (
            pick.model && <div className="row"><button className="primary" disabled={busy} onClick={go(() => download(pick.model!))}>Download{pick.download ? ` (${(pick.download / 1e9).toFixed(1)} GB)` : ""}</button>{again}</div>
          )}
        </>
      )}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
