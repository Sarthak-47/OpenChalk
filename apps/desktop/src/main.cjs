const { app, BrowserWindow, Menu, dialog, ipcMain, safeStorage, session, shell, nativeTheme, systemPreferences, utilityProcess } = require("electron");
const { spawn } = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const net = require("node:net");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { PORT, HOME, ORIGIN, ENGINE_PORT, SECRET_HEADER } = require("./config.cjs");
const ollama = require("./ollama.cjs");
const { hardware, chooseModel } = require("./hardware.cjs");
const { checkForUpdate } = require("./updates.cjs");
const voice = require("./voice.cjs");

const t0 = performance.now();
fs.mkdirSync(HOME, { recursive: true });
app.setPath("userData", path.join(HOME, "app"));
app.setPath("sessionData", path.join(HOME, "app"));
app.setAppUserModelId("app.openchalk.desktop");
if (!app.requestSingleInstanceLock()) app.exit(0);

const resources = app.isPackaged ? process.resourcesPath : path.join(__dirname, "../stage");
const python = process.platform === "win32" ? ["python.exe"] : ["bin", "python3"];
const SPLASH = pathToFileURL(path.join(__dirname, "splash.html")).href;
const secret = crypto.randomBytes(32).toString("hex"); // new every launch, never written down

let win, server, engine;
let quitting = false;
let ready = false;
let problem = null;
const crashes = { server: [], engine: [] };

const logDir = path.join(HOME, "app", "logs");
fs.mkdirSync(logDir, { recursive: true });
const logFile = path.join(logDir, "desktop.log");
if (fs.existsSync(logFile) && fs.statSync(logFile).size > 1e6) fs.renameSync(logFile, `${logFile}.old`);
const log = (...a) => fs.appendFileSync(logFile, `${new Date().toISOString()} +${Math.round(performance.now() - t0)}ms ${a.join(" ")}\n`);
process.on("uncaughtException", (e) => { log("uncaught", e.stack); stopChildren(); app.exit(1); });

/** Three crashes in a minute is a fault, not bad luck. */
function mayRestart(what) {
  const now = Date.now();
  crashes[what] = [...crashes[what].filter((t) => now - t < 60_000), now];
  return crashes[what].length <= 3;
}

/* ---------- the key that seals API keys in the database ---------- */

async function dataKey() {
  const file = path.join(HOME, "app", "key.bin");
  if (!(await safeStorage.isAsyncEncryptionAvailable())) return null;
  if (fs.existsSync(file)) {
    try {
      const { result } = await safeStorage.decryptStringAsync(fs.readFileSync(file));
      return result;
    } catch {
      // Copied from another computer or Windows account. Keep the old file; the student pastes the key again.
      log("key.bin belongs to another Windows account; starting a new one");
      fs.renameSync(file, `${file}.${Date.now()}.old`);
    }
  }
  const key = crypto.randomBytes(32).toString("base64");
  fs.writeFileSync(file, await safeStorage.encryptStringAsync(key));
  return key;
}

/* ---------- children ---------- */

function portFree() {
  return new Promise((resolve) => {
    const s = net.createServer();
    s.once("error", (e) => resolve(e.code));
    s.listen({ port: PORT, host: "127.0.0.1", exclusive: true }, () => s.close(() => resolve(null)));
  });
}

/** True only if the process on our port knows this launch's secret. The secret itself is not sent. */
async function serverIsOurs() {
  const nonce = crypto.randomBytes(16).toString("hex");
  const want = crypto.createHmac("sha256", secret).update(nonce).digest("hex");
  try {
    const res = await fetch(`${ORIGIN}/__desktop/health?n=${nonce}`, { signal: AbortSignal.timeout(1500) });
    return (await res.text()) === want;
  } catch {
    return false;
  }
}

async function startServer() {
  const taken = await portFree();
  if (taken) {
    throw Object.assign(new Error(taken), {
      kind: "port",
      text: taken === "EACCES"
        ? `Windows has reserved port ${PORT}, which OpenChalk needs. Restarting the computer usually frees it.`
        : `Another program is using port ${PORT}, which OpenChalk needs. Close that program, then try again. Your library is safe.`,
    });
  }
  const key = await dataKey();
  const child = utilityProcess.fork(path.join(__dirname, "server-host.cjs"), [], { serviceName: "OpenChalk server", stdio: "pipe" });
  server = child;
  child.stdout.on("data", (d) => log("web:", String(d).trim()));
  child.stderr.on("data", (d) => log("web!", String(d).trim()));
  child.on("exit", (code) => {
    log("web server exited", code);
    if (server === child) server = null;
    if (quitting || !ready) return;
    ready = false;
    if (mayRestart("server")) boot();
    else fail("OpenChalk's own server keeps stopping. Your library is safe.");
  });
  child.postMessage({
    type: "start",
    serverFile: path.join(resources, "web", "apps", "web", "server.js"),
    port: PORT, secret, header: SECRET_HEADER,
    env: { OPENCHALK_DATA_DIR: HOME, OPENCHALK_KEY: key ?? "", OPENCHALK_DESKTOP: "1", OLLAMA_BASE_URL: `${ollama.baseUrl()}/v1` },
  });
  if (engine?.url) child.postMessage({ type: "engine", url: engine.url });
  for (let i = 0; i < 300; i++) {
    if (server !== child) throw new Error("The server stopped while starting.");
    if (await serverIsOurs()) return;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error("The server took too long to start.");
}

const root = path.join(resources, "python");
const exe = path.join(root, ...python);
const VOICE = path.join(HOME, "voice");
let fetching = null; // set while the voice downloads
const engineEnv = () => ({
  SystemRoot: process.env.SystemRoot, TEMP: process.env.TEMP, TMP: process.env.TMP, PATH: process.env.PATH, OPENBLAS_NUM_THREADS: "1",
  OPENCHALK_MODELS_DIR: path.join(VOICE, "models"), OPENCHALK_TMP_DIR: path.join(HOME, "app", "tmp"),
});

/** Optional: without it, answers are still taught but not double-checked with SymPy. */
function startEngine() {
  if (!fs.existsSync(exe)) return log("no engine bundled");
  // -I: ignore the user's own Python settings and packages.
  const child = spawn(exe, ["-I", "-B", "-u", path.join(root, "run_engine.py")], {
    cwd: root, windowsHide: true, stdio: ["pipe", "pipe", "pipe"],
    env: engineEnv(),
  });
  engine = child;
  child.stdin.on("error", () => {});
  child.stdin.end(`${JSON.stringify({ secret, header: SECRET_HEADER, port: ENGINE_PORT, parent: process.pid, voice: VOICE })}\n`);
  child.stdout.on("data", (d) => {
    const m = /"port": ?(\d+)/.exec(String(d));
    if (!m) return;
    child.url = `http://127.0.0.1:${m[1]}`;
    log("engine listening");
    server?.postMessage({ type: "engine", url: child.url });
  });
  child.stderr.on("data", (d) => log("engine!", String(d).trim()));
  child.on("error", (e) => log("engine failed to start", e.code)); // Smart App Control or antivirus
  child.on("exit", (code) => {
    log("engine exited", code);
    if (engine === child) engine = null;
    if (!quitting && child.replace) startEngine();
    else if (!quitting && mayRestart("engine")) setTimeout(() => !quitting && startEngine(), 1000);
  });
}

function stopChildren() {
  fetching?.abort();
  try { engine?.kill(); } catch { /* already gone */ }
  try { server?.kill(); } catch { /* already gone */ }
}

async function shutdown() {
  fetching?.abort();
  engine?.kill(); // holds no data; its job object takes the SymPy worker with it
  const child = server;
  if (!child) return;
  const gone = new Promise((r) => child.once("exit", r));
  child.postMessage({ type: "stop" }); // closes SQLite cleanly
  await Promise.race([gone, new Promise((r) => setTimeout(r, 3000))]);
  if (server === child) child.kill();
}

/* ---------- window ---------- */

const ours = (url) => { try { return new URL(url).origin === ORIGIN; } catch { return false; } };
const openOutside = (url) => { if (/^https?:\/\//i.test(url) && !ours(url)) void shell.openExternal(url); };

function fail(text) {
  problem = text;
  log("problem:", text);
  if (win && !win.isDestroyed()) void win.loadURL(SPLASH);
}

function lockDown(ses) {
  ses.webRequest.onBeforeSendHeaders({ urls: [`${ORIGIN}/*`] }, (d, cb) => cb({ requestHeaders: { ...d.requestHeaders, [SECRET_HEADER]: secret } }));
  const allow = (permission, url, types) =>
    ours(url) && (permission === "media" ? types.length > 0 && types.every((t) => t === "audio") : permission === "clipboard-sanitized-write");
  ses.setPermissionRequestHandler((_wc, permission, cb, d) => {
    const ok = allow(permission, d.requestingUrl, d.mediaTypes ?? []);
    if (ok && permission === "media" && process.platform === "win32" && systemPreferences.getMediaAccessStatus("microphone") === "denied") {
      void dialog.showMessageBox(win, { type: "info", message: "Windows is blocking the microphone.", detail: "Open Settings, Privacy & security, Microphone, and let desktop apps use it." });
    }
    cb(ok);
  });
  ses.setPermissionCheckHandler((_wc, permission, origin, d) => allow(permission, origin, d.mediaType ? [d.mediaType] : []));
  ses.setDevicePermissionHandler(() => false);
}

function createWindow() {
  win = new BrowserWindow({
    width: 1280, height: 840, minWidth: 480, minHeight: 500, backgroundColor: nativeTheme.shouldUseDarkColors ? "#151918" : "#ffffff", autoHideMenuBar: true, title: "OpenChalk",
    webPreferences: { preload: path.join(__dirname, "preload.cjs"), sandbox: true, contextIsolation: true, nodeIntegration: false, webSecurity: true, spellcheck: true },
  });
  const wc = win.webContents;
  wc.setWindowOpenHandler(({ url }) => { openOutside(url); return { action: "deny" }; });
  const guard = (e) => { if (!ours(e.url) && e.url !== SPLASH) { e.preventDefault(); if (e.isMainFrame) openOutside(e.url); } };
  wc.on("will-navigate", guard);
  wc.on("will-frame-navigate", guard);
  wc.on("will-redirect", guard);
  wc.on("will-attach-webview", (e) => e.preventDefault());
  // Electron ignores the page's own "leave?" question, so a lecture being recorded would block closing without a word.
  wc.on("will-prevent-unload", (e) => {
    const leave = dialog.showMessageBoxSync(win, { type: "warning", buttons: ["Keep recording", "Leave"], defaultId: 0, cancelId: 0, message: "A recording is still running.", detail: "What was recorded so far is kept, and you can add it next time." }) === 1;
    if (leave) e.preventDefault(); else quitting = false;
  });
  wc.on("render-process-gone", (_e, d) => { log("page crashed", d.reason); if (!quitting && ready) void win.loadURL(ORIGIN); });
  wc.on("did-finish-load", () => log("loaded", wc.getURL().replace(/file:.*/, "splash")));
  wc.on("context-menu", (_e, p) => {
    const items = [
      ...p.dictionarySuggestions.slice(0, 4).map((s) => ({ label: s, click: () => wc.replaceMisspelling(s) })),
      ...(p.isEditable ? [{ role: "cut" }, { role: "copy" }, { role: "paste" }] : p.selectionText ? [{ role: "copy" }] : []),
    ];
    if (items.length) Menu.buildFromTemplate(items).popup({ window: win });
  });
  void win.loadURL(SPLASH);
}

async function boot() {
  problem = null;
  try {
    await startServer();
    ready = true;
    log("server ready");
    await win.loadURL(ORIGIN);
  } catch (e) {
    if (!quitting) fail(e.text ?? `OpenChalk could not start. ${e.message}`);
  }
}

/* ---------- what pages may ask of the app ---------- */

function handle(channel, from, fn) {
  ipcMain.handle(channel, (e, ...args) => {
    const url = e.senderFrame?.url ?? "";
    if (e.senderFrame !== win?.webContents.mainFrame || !(from === "splash" ? url === SPLASH : ours(url))) throw new Error("Not allowed.");
    return fn(...args);
  });
}

let pulling = null;
handle("problem", "splash", () => problem);
handle("retry", "splash", () => boot());
handle("open-library", "splash", () => shell.openPath(HOME));
handle("quit", "splash", () => app.quit());
handle("ollama:status", "app", async () => {
  const [status, hw] = await Promise.all([ollama.detect(), hardware()]);
  return { ...status, hardware: hw, suggestion: chooseModel(hw) };
});
handle("ollama:start", "app", () => ollama.start());
handle("ollama:download-page", "app", () => shell.openExternal("https://ollama.com/download/windows"));
handle("ollama:cancel", "app", () => pulling?.abort());
handle("ollama:pull", "app", async (model) => {
  if (pulling) throw new Error("A model is already downloading.");
  pulling = new AbortController();
  try {
    return await ollama.pull(String(model), (p) => win?.webContents.send("ollama:progress", p), pulling.signal);
  } finally {
    pulling = null;
  }
});
async function voiceReady() {
  if (!engine?.url) return false;
  const health = await fetch(`${engine.url}/health`, { headers: { [SECRET_HEADER]: secret }, signal: AbortSignal.timeout(5000) }).then((r) => r.json()).catch(() => ({}));
  return Boolean(health.tts && health.stt);
}
handle("voice:status", "app", async () => ({
  state: fetching ? "downloading" : (await voiceReady()) ? "ready" : "missing",
  ...voice.sizes(VOICE, path.join(root, "Lib/site-packages/openchalk_engine/voice_pack.json")),
}));
handle("voice:cancel", "app", () => fetching?.abort());
handle("voice:install", "app", async () => {
  if (fetching) throw new Error("The voice is already downloading.");
  fetching = new AbortController();
  try {
    const r = await voice.install(exe, ["-I", "-B", "-u", "-m", "openchalk_engine.voice_pack", VOICE], (p) => win?.webContents.send("voice:progress", p), fetching.signal);
    if (r.trouble) log("voice!", r.trouble);
    if (!r.ok) return r;
    // The engine looks for the voice when it starts.
    if (engine) { engine.replace = true; engine.kill(); } else startEngine();
    for (let i = 0; i < 60; i++) {
      await new Promise((done) => setTimeout(done, 500));
      if (await voiceReady()) return { ok: true };
    }
    log("voice installed, but the engine does not offer it");
    return { ok: false, error: "The voice is downloaded but did not start. Close OpenChalk and open it again. If that does not help, your antivirus may be blocking it." };
  } finally {
    fetching = null;
  }
});
// Copies from the Store are updated by the Store.
handle("update:check", "app", () => (process.windowsStore ? null : checkForUpdate(app.getVersion())));
handle("update:open", "app", () => shell.openExternal("https://github.com/Sarthak-47/OpenChalk/releases/latest"));
handle("library:open", "app", () => shell.openPath(HOME));

/* ---------- life cycle ---------- */

app.on("second-instance", () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } log("second launch: focused the open window"); });
app.on("window-all-closed", () => app.quit());
let stopped = false;
app.on("before-quit", () => { quitting = true; });
app.on("will-quit", (e) => {
  if (stopped) return;
  e.preventDefault();
  void shutdown().finally(() => { stopped = true; log("clean exit"); app.quit(); });
});
void app.whenReady().then(() => {
  log("start", app.getVersion(), "electron", process.versions.electron, "node", process.versions.node);
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: "Edit", submenu: [{ role: "undo" }, { role: "redo" }, { type: "separator" }, { role: "cut" }, { role: "copy" }, { role: "paste" }, { role: "selectAll" }] },
    { label: "View", submenu: [{ role: "reload" }, { role: "resetZoom" }, { role: "zoomIn" }, { role: "zoomOut" }, { role: "togglefullscreen" }] },
    { label: "Help", submenu: [{ label: "Open my library folder", click: () => shell.openPath(HOME) }] },
  ]));
  lockDown(session.defaultSession);
  createWindow();
  startEngine();
  void boot();
});
