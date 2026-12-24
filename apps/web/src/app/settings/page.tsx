"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Icon } from "@/components/Icon";
import { LetteringChoice } from "@/components/Lettering";
import { OllamaSetup } from "./OllamaSetup";
import { VoiceSetup } from "./VoiceSetup";
import { YourData } from "./YourData";
import { postJson } from "@/lib/client";
import { useDesktop } from "@/lib/desktop";
import { HERE, OFFERED, WEBSITE } from "@/lib/edition";
import { providerInfo, type ProviderId } from "@/lib/llm/catalog";

type Pid = ProviderId;
const LOCAL = OFFERED.filter((id) => !providerInfo(id).needsKey);
const ONLINE = OFFERED.filter((id) => providerInfo(id).needsKey);

interface Loaded {
  config: { provider: Pid; model: string; visionModel?: string; gradingModel?: string; baseUrl?: string; thinkEffort?: string; under18?: boolean; hasKey: boolean };
  ollamaModels: string[];
  engine: { ok: boolean; stt: boolean; tts: boolean; sympy: boolean };
}

export default function SettingsPage() {
  const [data, setData] = useState<Loaded | null>(null);
  const [failed, setFailed] = useState(false);
  const [form, setForm] = useState({ provider: OFFERED[0], model: "", visionModel: "", gradingModel: "", baseUrl: "", apiKey: "", thinkEffort: "", under18: undefined as boolean | undefined });
  const [status, setStatus] = useState<{ kind: "ok" | "bad" | "info"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const app = useDesktop();
  const [update, setUpdate] = useState<{ version: string } | null>(null);
  useEffect(() => void app?.checkForUpdate().then(setUpdate, () => {}), [app]);

  useEffect(() => {
    fetch("/api/settings")
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error("Settings could not be read"))))
      .then((d: Loaded) => {
        setData(d);
        setForm({ provider: d.config.provider, model: d.config.model, visionModel: d.config.visionModel ?? "", gradingModel: d.config.gradingModel ?? "", baseUrl: d.config.baseUrl ?? "", apiKey: "", thinkEffort: d.config.thinkEffort ?? "", under18: d.config.under18 });
      })
      .catch(() => setFailed(true));
  }, []);

  const p = providerInfo(form.provider);
  const tooYoung = p.needsKey && form.under18 === true && !p.under18;
  const ready = Boolean(form.model) && !tooYoung && (!p.needsKey || form.under18 !== undefined);
  const local = form.provider === "ollama" ? data?.ollamaModels ?? [] : [];

  /** Model names and addresses belong to one provider, so they do not move along to the next. */
  function choose(provider: Pid) {
    const was = data?.config;
    if (was?.provider === provider) setForm({ ...form, provider, model: was.model, visionModel: was.visionModel ?? "", gradingModel: was.gradingModel ?? "", baseUrl: was.baseUrl ?? "", apiKey: "" });
    else setForm({ ...form, provider, model: providerInfo(provider).model || (provider === "ollama" ? data?.ollamaModels[0] ?? "" : ""), visionModel: "", gradingModel: "", baseUrl: "", apiKey: "" });
  }

  async function save(test: boolean) {
    setBusy(true);
    setStatus(null);
    try {
      await postJson("/api/settings", form, "PUT");
      if (!test) setStatus({ kind: "ok", text: "Saved." });
      else {
        setStatus({ kind: "info", text: p.needsKey ? "Saved. Testing the model…" : "Saved. Testing the model (it can take a minute to load)…" });
        const r = await postJson<{ ok: boolean; reply?: string; error?: string; ms: number }>("/api/settings/test", {});
        setStatus(r.ok ? { kind: "ok", text: `Works. Replied in ${(r.ms / 1000).toFixed(1)} s: “${r.reply}”` } : { kind: "bad", text: r.error ?? "Failed." });
      }
    } catch (e) {
      setStatus({ kind: "bad", text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  }

  if (failed) return <main className="page"><h1>Settings</h1><p className="notice bad" role="alert">Settings could not be loaded. {WEBSITE ? "Reload this page to try again." : "Check that OpenChalk is still running, then reload this page."}</p></main>;
  if (!data) return <main className="page"><span className="spinner" /></main>;

  return (
    <main className="page">
      <Link className="btn ghost" style={{ marginLeft: -12 }} href="/"><Icon name="back" /> Home</Link>
      <h1 style={{ marginTop: 18 }}>Settings</h1>
      <p className="muted">
        Your subjects, results and keys are kept {HERE}. OpenChalk has no server of its own and never sees them.
      </p>

      {update && app && (
        <p className="notice row" role="status">
          OpenChalk {update.version} is out. <button onClick={() => void app.openReleases()}>See what is new and download it</button>
        </p>
      )}

      <section className="section stack">
        <h2>Choose how OpenChalk thinks</h2>
        <p className="muted">
          Cards, reviews and imports work without AI. Making notes and quizzes, and the tutor, need a model
          {WEBSITE ? " from an online service, with your own account there." : ": one on this computer, or an online service with your own account there."}
        </p>
        <div className="field">
          <label htmlFor="provider">Where the model runs</label>
          <select id="provider" value={form.provider} onChange={(e) => choose(e.target.value as Pid)}>
            {LOCAL.length > 0 && (
              <optgroup label="On this computer: private and free">
                {LOCAL.map((id) => <option key={id} value={id}>{providerInfo(id).choice}</option>)}
              </optgroup>
            )}
            <optgroup label="Online">
              {ONLINE.map((id) => <option key={id} value={id}>{providerInfo(id).choice}</option>)}
            </optgroup>
          </select>
          {p.needsKey && <p className="small muted">Your notes and questions are sent to {p.label} to be answered. {p.note}</p>}
          {WEBSITE && <p className="small muted">To use a free model on your own computer instead, get the OpenChalk app.</p>}
        </div>
        {p.needsKey && (
          <fieldset className="field">
            <legend>What is your age?</legend>
            <div className="row">
              <label className="check"><input type="radio" name="age" checked={form.under18 === true} onChange={() => setForm({ ...form, under18: true })} /> Under 18</label>
              <label className="check"><input type="radio" name="age" checked={form.under18 === false} onChange={() => setForm({ ...form, under18: false })} /> 18 or over</label>
            </div>
            <p className="small muted">These companies have different age rules. Your answer is kept {HERE}.</p>
            {tooYoung && (
              <p className="notice warn small">
                {p.label} is only for people who are 18 or over. {WEBSITE ? "" : "A model on this computer has no such rule. "}
                {ONLINE.filter((id) => providerInfo(id).under18).map((id) => providerInfo(id).label).join(" or ")} can be used with a parent&apos;s permission, from the age that company sets in your country.
              </p>
            )}
          </fieldset>
        )}
        <div className="field">
          <label htmlFor="model">Model</label>
          {local.length > 0 ? (
            <select id="model" value={form.model} onChange={(e) => setForm({ ...form, model: e.target.value })}>
              {!local.includes(form.model) && <option value={form.model}>{form.model}</option>}
              {local.map((m) => <option key={m} value={m}>{m}</option>)}
            </select>
          ) : (
            <input id="model" value={form.model} onChange={(e) => setForm({ ...form, model: e.target.value })} placeholder={p.model || "model name"} />
          )}
          {form.provider === "ollama" && local.length === 0 && app && (
            <OllamaSetup
              app={app}
              onChange={(model) =>
                void fetch("/api/settings").then((r) => r.json()).then((d: Loaded) => {
                  setData(d);
                  if (model ?? d.ollamaModels[0]) setForm((f) => ({ ...f, model: model ?? d.ollamaModels[0] }));
                })
              }
            />
          )}
          {form.provider === "ollama" && local.length === 0 && !app && (
            <div className="notice small">
              <p><strong>Ollama is not running, or has no models yet.</strong></p>
              <ol>
                <li>Install it from <a href="https://ollama.com/download" target="_blank" rel="noreferrer">ollama.com/download</a> and open it.</li>
                <li>Get a model that fits your graphics card: <code>ollama pull qwen3.5:9b</code> (8 GB) or <code>ollama pull qwen3.5:4b</code> (less).</li>
                <li>Reload this page and pick it.</li>
              </ol>
              <p>No strong graphics card? Choose an online service above. It needs an account there, and most cost a little.</p>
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
          <p className="small muted">Must accept images (for example Qwen 3.5, Gemma 4, or any OpenAI or Claude model). On Groq, use qwen/qwen3.8-27b.</p>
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
            {p.keyUrl && <p className="small muted">Make one at <a href={p.keyUrl} target="_blank" rel="noreferrer">{p.keyUrl.replace("https://", "")}</a>. Set a spending limit there too, so a mistake cannot cost much.</p>}
          </div>
        )}
        {!WEBSITE && <details>
          <summary className="small muted">Advanced</summary>
          <div className="field" style={{ marginTop: 8 }}>
            <label htmlFor="base">Base URL override</label>
            <input id="base" value={form.baseUrl} onChange={(e) => setForm({ ...form, baseUrl: e.target.value })} placeholder="e.g. http://192.168.1.20:11434/v1" />
          </div>
        </details>}
        <div className="row">
          <button className="primary" disabled={busy || !ready} onClick={() => save(true)}>{busy && <span className="spinner" />} Save and test</button>
          <button disabled={busy || !ready} onClick={() => save(false)}>Save</button>
        </div>
        {status && <p role="status" className={`notice ${status.kind === "bad" ? "bad" : status.kind === "info" ? "warn" : ""}`}>{status.text}</p>}
      </section>

      {app && <VoiceSetup app={app} />}

      <YourData />

      <section className="section stack">
        <h2>Reading</h2>
        <LetteringChoice />
        <p className="small muted">Easier to read for some people, for example with dyslexia. The tutor still writes on the board by hand.</p>
      </section>

      {!WEBSITE && !app && <section className="section stack">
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
      </section>}
    </main>
  );
}
