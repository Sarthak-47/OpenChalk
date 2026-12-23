"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Icon } from "@/components/Icon";
import { LetteringChoice } from "@/components/Lettering";
import { YourData } from "./YourData";
import { postJson } from "@/lib/client";

const PROVIDERS = {
  ollama: { label: "Ollama (local, free)", needsKey: false, models: "" },
  lmstudio: { label: "LM Studio (local, free)", needsKey: false, models: "" },
  groq: { label: "Groq (free tier, your key)", needsKey: true, models: "openai/gpt-oss-120b" },
  gemini: { label: "Google Gemini (free tier, your key)", needsKey: true, models: "gemini-3.5-flash-lite" },
  openrouter: { label: "OpenRouter (your key)", needsKey: true, models: "" },
  openai: { label: "OpenAI (your key)", needsKey: true, models: "" },
  anthropic: { label: "Anthropic Claude (your key)", needsKey: true, models: "claude-opus-5-5" },
} as const;
type Pid = keyof typeof PROVIDERS;

interface Loaded {
  config: { provider: Pid; model: string; visionModel?: string; gradingModel?: string; baseUrl?: string; thinkEffort?: string; hasKey: boolean };
  ollamaModels: string[];
  engine: { ok: boolean; stt: boolean; tts: boolean; sympy: boolean };
}

export default function SettingsPage() {
  const [data, setData] = useState<Loaded | null>(null);
  const [failed, setFailed] = useState(false);
  const [form, setForm] = useState({ provider: "ollama" as Pid, model: "", visionModel: "", gradingModel: "", baseUrl: "", apiKey: "", thinkEffort: "" });
  const [status, setStatus] = useState<{ kind: "ok" | "bad" | "info"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    fetch("/api/settings")
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error("Settings could not be read"))))
      .then((d: Loaded) => {
        setData(d);
        setForm({ provider: d.config.provider, model: d.config.model, visionModel: d.config.visionModel ?? "", gradingModel: d.config.gradingModel ?? "", baseUrl: d.config.baseUrl ?? "", apiKey: "", thinkEffort: d.config.thinkEffort ?? "" });
      })
      .catch(() => setFailed(true));
  }, []);

  const p = PROVIDERS[form.provider];
  const local = form.provider === "ollama" ? data?.ollamaModels ?? [] : [];

  /** Model names and addresses belong to one provider, so they do not move along to the next. */
  function choose(provider: Pid) {
    const was = data?.config;
    if (was?.provider === provider) setForm({ ...form, provider, model: was.model, visionModel: was.visionModel ?? "", gradingModel: was.gradingModel ?? "", baseUrl: was.baseUrl ?? "", apiKey: "" });
    else setForm({ ...form, provider, model: PROVIDERS[provider].models || (provider === "ollama" ? data?.ollamaModels[0] ?? "" : ""), visionModel: "", gradingModel: "", baseUrl: "", apiKey: "" });
  }

  async function save(test: boolean) {
    setBusy(true);
    setStatus(null);
    try {
      await postJson("/api/settings", form, "PUT");
      if (!test) setStatus({ kind: "ok", text: "Saved." });
      else {
        setStatus({ kind: "info", text: "Saved. Testing the model (a local model can take a minute to load)…" });
        const r = await postJson<{ ok: boolean; reply?: string; error?: string; ms: number }>("/api/settings/test", {});
        setStatus(r.ok ? { kind: "ok", text: `Works. Replied in ${(r.ms / 1000).toFixed(1)} s: “${r.reply}”` } : { kind: "bad", text: r.error ?? "Failed." });
      }
    } catch (e) {
      setStatus({ kind: "bad", text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  }

  if (failed) return <main className="page"><h1>Settings</h1><p className="notice bad" role="alert">Settings could not be loaded. Check that OpenChalk is still running, then reload this page.</p></main>;
  if (!data) return <main className="page"><span className="spinner" /></main>;

  return (
    <main className="page">
      <Link className="btn ghost" style={{ marginLeft: -12 }} href="/"><Icon name="back" /> Home</Link>
      <h1 style={{ marginTop: 18 }}>Settings</h1>
      <p className="muted">
        OpenChalk is free. It runs on a model on your own computer, or with your own API key. Your study sets stay on this machine; keys are
        stored only in your local database.
      </p>

      <section className="section stack">
        <h2>AI model</h2>
        <div className="field">
          <label htmlFor="provider">Provider</label>
          <select id="provider" value={form.provider} onChange={(e) => choose(e.target.value as Pid)}>
            {Object.entries(PROVIDERS).map(([id, v]) => (
              <option key={id} value={id}>{v.label}</option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="model">Model</label>
          {local.length > 0 ? (
            <select id="model" value={form.model} onChange={(e) => setForm({ ...form, model: e.target.value })}>
              {!local.includes(form.model) && <option value={form.model}>{form.model}</option>}
              {local.map((m) => <option key={m} value={m}>{m}</option>)}
            </select>
          ) : (
            <input id="model" value={form.model} onChange={(e) => setForm({ ...form, model: e.target.value })} placeholder={p.models || "model name"} />
          )}
          {form.provider === "ollama" && local.length === 0 && (
            <div className="notice small">
              <p><strong>Ollama is not running, or has no models yet.</strong></p>
              <ol>
                <li>Install it from <a href="https://ollama.com/download" target="_blank" rel="noreferrer">ollama.com/download</a> and open it.</li>
                <li>Get a model that fits your graphics card: <code>ollama pull qwen3.5:9b</code> (8 GB) or <code>ollama pull qwen3.5:4b</code> (less).</li>
                <li>Reload this page and pick it.</li>
              </ol>
              <p>No strong graphics card? Choose Groq or Gemini above; both have a free tier.</p>
            </div>
          )}
        </div>
        <div className="field">
          <label htmlFor="vision">Vision model for photos and scanned pages (optional)</label>
          {local.length > 0 ? (
            <select id="vision" value={form.visionModel} onChange={(e) => setForm({ ...form, visionModel: e.target.value })}>
              <option value="">Same as the main model</option>
              {local.map((m) => <option key={m} value={m}>{m}</option>)}
            </select>
          ) : (
            <input id="vision" value={form.visionModel} onChange={(e) => setForm({ ...form, visionModel: e.target.value })} placeholder="Leave empty to use the main model" />
          )}
          <p className="small muted">Must accept images (for example Gemma 3/4, Qwen 3.5, Qwen-VL, LLaVA, or any Claude/Gemini model).</p>
        </div>
        <div className="field">
          <label htmlFor="grading">Grading model for written tests (optional)</label>
          {local.length > 0 ? (
            <select id="grading" value={form.gradingModel} onChange={(e) => setForm({ ...form, gradingModel: e.target.value })}>
              <option value="">Same as the main model</option>
              {local.map((m) => <option key={m} value={m}>{m}</option>)}
            </select>
          ) : (
            <input id="grading" value={form.gradingModel} onChange={(e) => setForm({ ...form, gradingModel: e.target.value })} placeholder="Leave empty to use the main model" />
          )}
          <p className="small muted">Pick the model that marks most consistently. On an 8 GB GPU, switching models adds a few seconds while it loads.</p>
        </div>
        {form.provider === "ollama" && (
          <div className="field">
            <label htmlFor="effort">Thinking for grading written answers</label>
            <select id="effort" value={form.thinkEffort} onChange={(e) => setForm({ ...form, thinkEffort: e.target.value })}>
              <option value="">On (default)</option>
              <option value="none">Off: much faster</option>
              <option value="high">High: slowest, most careful</option>
            </select>
            <p className="small muted">Also used when the calculator rejects a Solve step and the model has to fix it. Chat, the live tutor and find-my-mistake answer without thinking, so they stay fast.</p>
          </div>
        )}
        {p.needsKey && (
          <div className="field">
            <label htmlFor="key">API key</label>
            <input id="key" type="password" autoComplete="off" value={form.apiKey} onChange={(e) => setForm({ ...form, apiKey: e.target.value })} placeholder={data.config.hasKey && data.config.provider === form.provider ? "Saved. Leave empty to keep it" : "Paste your key"} />
          </div>
        )}
        <details>
          <summary className="small muted">Advanced</summary>
          <div className="field" style={{ marginTop: 8 }}>
            <label htmlFor="base">Base URL override</label>
            <input id="base" value={form.baseUrl} onChange={(e) => setForm({ ...form, baseUrl: e.target.value })} placeholder="e.g. http://192.168.1.20:11434/v1" />
          </div>
        </details>
        <div className="row">
          <button className="primary" disabled={busy || !form.model} onClick={() => save(true)}>{busy && <span className="spinner" />} Save and test</button>
          <button disabled={busy || !form.model} onClick={() => save(false)}>Save</button>
        </div>
        {status && <p role="status" className={`notice ${status.kind === "bad" ? "bad" : status.kind === "info" ? "warn" : ""}`}>{status.text}</p>}
      </section>

      <YourData />

      <section className="section stack">
        <h2>Reading</h2>
        <LetteringChoice />
        <p className="small muted">Easier to read for some people, for example with dyslexia. The tutor still writes on the board by hand.</p>
      </section>

      <section className="section stack">
        <h2>Local engine (voice and algebra checks)</h2>
        <p className="muted">
          The optional OpenChalk engine adds private, on-device speech for the live tutor and SymPy checks for algebra. Without it, the live
          tutor uses your browser&apos;s built-in voices.
        </p>
        <div className="row">
          <span className={`badge ${data.engine.ok ? "ok" : "warn"}`}>Engine: {data.engine.ok ? "running" : "not running"}</span>
          <span className={`badge ${data.engine.stt ? "ok" : "warn"}`}>Speech-to-text: {data.engine.stt ? "local" : "browser"}</span>
          <span className={`badge ${data.engine.tts ? "ok" : "warn"}`}>Voice: {data.engine.tts ? "local (Kokoro)" : "browser"}</span>
          <span className={`badge ${data.engine.sympy ? "ok" : "warn"}`}>SymPy: {data.engine.sympy ? "on" : "off"}</span>
        </div>
        {!data.engine.ok && <p className="small muted">Start it from <code>services/engine</code>. The README shows how.</p>}
      </section>
    </main>
  );
}
