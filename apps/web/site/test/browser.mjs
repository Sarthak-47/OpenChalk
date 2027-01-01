import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

/** Drives an installed Chrome or Edge over its own debugging protocol, so the tests need no extra download. */
const EXES = {
  chrome: [process.env.CHROME, "C:/Program Files/Google/Chrome/Application/chrome.exe", "/usr/bin/google-chrome", "/usr/bin/chromium", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"],
  edge: [process.env.EDGE, "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", "/usr/bin/microsoft-edge", "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge"],
};
export const wait = (ms) => new Promise((r) => setTimeout(r, ms));

export async function launch({ browser, dir, fresh = true, port = 3215 }) {
  const exe = EXES[browser]?.find((f) => f && existsSync(f));
  if (!exe) throw new Error(`${browser} was not found. Set ${browser.toUpperCase()} to its path.`);
  const profile = path.join(dir, `profile-${browser}`);
  const downloads = path.join(dir, `downloads-${browser}`);
  if (fresh) for (const d of [profile, downloads]) rmSync(d, { recursive: true, force: true });
  mkdirSync(downloads, { recursive: true });
  rmSync(path.join(profile, "DevToolsActivePort"), { force: true });

  const proc = spawn(exe, [
    "--headless=new",
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${profile}`,
    "--no-first-run",
    "--no-default-browser-check",
    "--disable-background-networking",
    "--disable-component-update",
    "--disable-sync",
    "--window-size=1280,900",
    // Edge lists even headless tabs in Alt+Tab, and Windows keeps them there after Edge has closed.
    "--disable-features=msWindowTabManagerPublic",
    "--ignore-certificate-errors",
    // Nothing in these tests may reach a real AI service.
    "--host-resolver-rules=MAP api.anthropic.com:443 127.0.0.1:3213, MAP api.openai.com 127.0.0.1:1, MAP api.groq.com 127.0.0.1:1, MAP openrouter.ai 127.0.0.1:1",
    ...(process.env.CI ? ["--no-sandbox"] : []),
    "about:blank",
  ], { stdio: "ignore" });
  // Also when a test fails half way: a browser left behind shows up in the user's Alt+Tab.
  process.once("exit", () => proc.kill());

  let version;
  for (let i = 0; i < 150 && !version; i++) {
    await wait(100);
    version = await fetch(`http://127.0.0.1:${port}/json/version`).then((r) => r.json()).catch(() => null);
  }
  if (!version) throw new Error(`${browser} did not start.`);
  const ws = new WebSocket(version.webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));

  let n = 0;
  const calls = new Map();
  const listeners = new Map();
  ws.onmessage = ({ data }) => {
    const m = JSON.parse(data);
    if (!m.id) return listeners.get(m.sessionId)?.(m);
    const [resolve, reject] = calls.get(m.id);
    calls.delete(m.id);
    if (m.error) reject(new Error(m.error.message));
    else resolve(m.result);
  };
  const send = (method, params = {}, sessionId) =>
    new Promise((a, b) => {
      calls.set(++n, [a, b]);
      ws.send(JSON.stringify({ id: n, method, params, sessionId }));
    });
  await send("Browser.setDownloadBehavior", { behavior: "allow", downloadPath: downloads });

  async function tab(url) {
    const { targetId } = await send("Target.createTarget", { url: "about:blank" });
    const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
    const logs = [];
    const s = (method, params) => send(method, params, sessionId);
    const hear = ({ method, params }) => {
      if (method === "Target.attachedToTarget") {
        listeners.set(params.sessionId, hear);
        for (const d of ["Runtime", "Log"]) void send(`${d}.enable`, {}, params.sessionId).catch(() => {});
      }
      if (method === "Runtime.consoleAPICalled") logs.push(`${params.type}: ${params.args.map((a) => a.value ?? a.description).join(" ")}`);
      if (method === "Runtime.exceptionThrown") logs.push(`exception: ${params.exceptionDetails.exception?.description ?? params.exceptionDetails.text}`);
      if (method === "Log.entryAdded") logs.push(`${params.entry.level}: ${params.entry.text}`);
    };
    listeners.set(sessionId, hear);
    for (const d of ["Runtime", "Log", "Page"]) await s(`${d}.enable`);
    await s("Target.setAutoAttach", { autoAttach: true, waitForDebuggerOnStart: false, flatten: true });

    const t = {
      logs,
      send: s,
      go: (u) => s("Page.navigate", { url: u }),
      /** Waits until the old page is gone, or a slow machine would go on with what it still shows. */
      async reload() {
        await t.eval(() => void (globalThis.__before = true));
        await s("Page.reload");
        await t.until(() => !globalThis.__before);
      },
      close: () => send("Target.closeTarget", { targetId }),
      async eval(f, ...args) {
        const expression = `Promise.resolve((${f})(...${JSON.stringify(args)})).then((v) => (v instanceof Node ? true : v))`;
        const r = await s("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true, userGesture: true });
        if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
        return r.result.value;
      },
      async until(f, ms = 10_000, ...args) {
        const start = Date.now();
        for (;;) {
          const v = await t.eval(f, ...args).catch(() => null);
          if (v) return v;
          if (Date.now() - start > ms) throw new Error(`Waited ${ms} ms for ${f}\nlogs: ${logs.join("\n")}\npage: ${await t.eval(() => document.body?.innerText.slice(0, 500))}`);
          await wait(25);
        }
      },
      async shot(file) {
        // A tab behind others draws nothing, and the picture would never come.
        await s("Page.bringToFront");
        const { data } = await s("Page.captureScreenshot", { format: "png" });
        writeFileSync(path.join(dir, file), Buffer.from(data, "base64"));
      },
    };
    if (url) await t.go(url);
    return t;
  }

  return {
    version: version.Browser,
    tab,
    /** Waits for a saved file whose name ends like this. */
    async saved(ending) {
      for (let i = 0; i < 80; i++) {
        const f = readdirSync(downloads).find((x) => x.endsWith(ending));
        if (f) return path.join(downloads, f);
        await wait(100);
      }
      throw new Error(`No ${ending} file was saved.`);
    },
    async close() {
      const gone = new Promise((r) => (proc.exitCode !== null ? r() : proc.on("exit", r)));
      await send("Browser.close").catch(() => {});
      await gone;
    },
  };
}
