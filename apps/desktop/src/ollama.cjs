// Finds the student's own Ollama and says exactly what is missing. Never installs anything by itself.
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawn } = require("node:child_process");

/** OLLAMA_HOST may be "0.0.0.0", "host", "host:port" or a URL; 0.0.0.0 is where it listens, not where to call. */
function baseUrl(env = process.env.OLLAMA_HOST) {
  let v = (env ?? "").trim().replace(/\/+$/, "") || "127.0.0.1:11434";
  if (!/^https?:\/\//i.test(v)) v = `http://${v.startsWith(":") ? `127.0.0.1${v}` : v}`;
  const u = new URL(v);
  if (u.hostname === "0.0.0.0" || u.hostname === "[::]") u.hostname = "127.0.0.1";
  if (!u.port && !/:\d+$/.test(v) && u.protocol === "http:") u.port = "11434";
  return u.origin;
}

function installed() {
  if (process.platform !== "win32") return null;
  const dirs = [path.join(process.env.LOCALAPPDATA ?? "", "Programs", "Ollama"), ...(process.env.PATH ?? "").split(";")];
  for (const d of dirs) if (path.isAbsolute(d) && fs.existsSync(path.join(d, "ollama.exe"))) return d;
  return null;
}

/**
 * state: ready | no-models | not-running | not-installed | port-conflict | not-responding
 */
async function detect({ url = baseUrl(), dir = installed() } = {}) {
  // No kept-alive connection: after Ollama restarts, a stale one fails and would look like another program.
  const get = (p) => fetch(url + p, { headers: { connection: "close" }, signal: AbortSignal.timeout(2500), redirect: "error" });
  let version;
  try {
    const res = await get("/api/version");
    version = res.ok ? (await res.json().catch(() => null))?.version : null;
    if (typeof version !== "string") return { state: "port-conflict", url };
  } catch (e) {
    if (e.name === "TimeoutError") return { state: "not-responding", url };
    const code = e.cause?.code ?? "";
    if (["ECONNREFUSED", "ENOTFOUND", "EHOSTUNREACH", "ENETUNREACH"].includes(code)) return { state: dir ? "not-running" : "not-installed", url };
    return { state: "port-conflict", url }; // something answered, but not in HTTP
  }
  try {
    const models = ((await (await get("/api/tags")).json()).models ?? []).map((m) => ({ name: m.name, size: m.size }));
    return { state: models.length ? "ready" : "no-models", url, version, models };
  } catch {
    return { state: "not-responding", url, version };
  }
}

/** Only on a click: opens the installed Ollama app, then waits for it to answer. */
async function start() {
  const dir = installed();
  if (!dir) return { state: "not-installed" };
  const tray = path.join(dir, "ollama app.exe");
  const child = fs.existsSync(tray)
    ? spawn(tray, [], { detached: true, stdio: "ignore" })
    : spawn(path.join(dir, "ollama.exe"), ["serve"], { detached: true, stdio: "ignore", windowsHide: true });
  child.on("error", () => {});
  child.unref();
  for (let i = 0; i < 20; i++) {
    await new Promise((r) => setTimeout(r, 1000));
    const s = await detect();
    if (s.state !== "not-running") return s;
  }
  return { state: "not-running" };
}

const modelsDir = () => process.env.OLLAMA_MODELS || path.join(os.homedir(), ".ollama", "models");
function freeSpace(dir = modelsDir()) {
  while (!fs.existsSync(dir) && path.dirname(dir) !== dir) dir = path.dirname(dir);
  const s = fs.statfsSync(dir);
  return s.bavail * s.bsize;
}

/**
 * Download a model through Ollama. Layers arrive in parallel and each reports its own total, so the bar adds them up
 * and never goes backwards. Calling again after a stop carries on from where it was.
 */
async function pull(model, onProgress = () => {}, signal, { url = baseUrl(), quietMs = 60_000 } = {}) {
  if (!/^[\w./-]+(:[\w.-]+)?$/.test(model)) throw new Error("That is not a model name.");
  const stop = new AbortController();
  const abort = () => stop.abort(new Error("cancelled"));
  signal?.addEventListener("abort", abort, { once: true });
  let timer;
  const alive = () => { clearTimeout(timer); timer = setTimeout(() => stop.abort(new Error("quiet")), quietMs); };
  const layers = new Map();
  let shown = 0;
  try {
    alive();
    const res = await fetch(`${url}/api/pull`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ model }), signal: stop.signal });
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? `Ollama returned an error (${res.status}).`);
    let buf = "";
    for await (const chunk of res.body.pipeThrough(new TextDecoderStream())) {
      alive();
      buf += chunk;
      const lines = buf.split("\n");
      buf = lines.pop();
      for (const line of lines) {
        if (!line.trim()) continue;
        const ev = JSON.parse(line);
        if (ev.error) throw new Error(ev.error); // sent inside a 200 reply
        if (ev.status === "success") { onProgress({ status: "done", fraction: 1 }); return { ok: true }; }
        if (ev.digest && ev.total) layers.set(ev.digest, { total: ev.total, completed: ev.completed ?? 0 });
        let total = 0, completed = 0;
        for (const l of layers.values()) { total += l.total; completed += l.completed; }
        shown = Math.max(shown, total ? Math.min(0.99, completed / total) : 0);
        onProgress({ status: ev.digest ? "downloading" : "working", fraction: shown, completed, total });
      }
    }
    throw new Error("The download stopped before it finished. Try again to carry on.");
  } catch (e) {
    if (signal?.aborted) return { ok: false, cancelled: true };
    if (stop.signal.aborted) return { ok: false, error: "Nothing arrived for a while. Check your internet connection, then try again to carry on." };
    return { ok: false, error: /fetch failed|terminated/.test(e.message) ? "Ollama stopped. Open it again, then try again to carry on." : e.message };
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", abort);
  }
}

module.exports = { baseUrl, installed, detect, start, pull, freeSpace, modelsDir };
