/**
 * The packaged app, driven from outside. Windows only.
 *   node test/app.cjs [folder with OpenChalk.exe]
 */
const { spawn, execFileSync } = require("node:child_process");
const fs = require("node:fs");
const http = require("node:http");
const net = require("node:net");
const os = require("node:os");
const path = require("node:path");
const { fake } = require("./fake-ollama.cjs");
const { attach } = require("./window.cjs");

const root = path.join(__dirname, "..");
const dir = path.resolve(process.argv[2] ?? path.join(root, "out/win-unpacked"));
const exe = path.join(dir, "OpenChalk.exe");
const work = path.join(root, "../../.cache/desktop-test");
const home = path.join(work, "a student's library"); // a space and an apostrophe, on purpose
fs.rmSync(work, { recursive: true, force: true });
fs.mkdirSync(work, { recursive: true });

const PORT = 3230;
const ENGINE = 3231;
const base = `http://127.0.0.1:${PORT}`;
const env = { ...process.env, OPENCHALK_HOME: home, OPENCHALK_PORT: String(PORT), OPENCHALK_ENGINE_PORT: String(ENGINE), OLLAMA_HOST: "127.0.0.1:3232" };
delete env.ELECTRON_RUN_AS_NODE;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
function check(name, ok, detail = "") {
  if (!ok) failed++;
  console.log(`${ok ? "  ok  " : "  FAIL"} ${name}${detail === "" ? "" : `  [${detail}]`}`);
}

/** Every process started from the app's folder. */
function processes() {
  const folder = `${dir}\\*`.replaceAll("'", "''");
  const script = `Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath -like '${folder}' } | ForEach-Object { [pscustomobject]@{ pid = $_.ProcessId; cmd = $_.CommandLine } } | ConvertTo-Json -Compress`;
  const out = execFileSync("powershell", ["-NoProfile", "-Command", script], { encoding: "utf8" }).trim();
  return out ? [JSON.parse(out)].flat() : [];
}
const launch = () => spawn(exe, ["--remote-debugging-port=3239", "--use-fake-device-for-media-stream"], { env, stdio: "ignore" });
const ended = (child, ms = 15_000) => (child.exitCode !== null ? true : Promise.race([new Promise((r) => child.once("exit", () => r(true))), sleep(ms).then(() => false)]));
const answer = (url, headers = {}) =>
  new Promise((r) =>
    http
      .get(url, { headers, timeout: 3000 }, (x) => {
        x.resume();
        r(x.statusCode);
      })
      .on("timeout", function () {
        this.destroy();
        r("timeout");
      })
      .on("error", (e) => r(e.code)),
  );

const atHome = `location.origin === '${base}' && document.readyState === 'complete' && document.body.innerText.includes('OpenChalk')`;
const post = (url, body, method = "POST") => `fetch('${url}', { method: '${method}', headers: { 'content-type': 'application/json' }, body: ${JSON.stringify(JSON.stringify(body))} }).then((r) => r.json())`;
const same = (a, b) => `${post("/api/engine/math/equivalent", { a, b })}.then((x) => x.equivalent)`;

async function main() {
  const local = await fake("ready", 3232);
  const files = () => fs.readdirSync(dir, { recursive: true }).map((f) => `${f} ${fs.statSync(path.join(dir, f)).mtimeMs}`).join("\n");
  const shipped = files();

  console.log("Opening");
  const start = performance.now();
  let child = launch();
  let w = await attach(3239);
  await w.until(atHome);
  check("the home page opens", true, `${Math.round(performance.now() - start)} ms`);
  check("pages cannot reach the computer", await w.js("typeof require === 'undefined' && typeof process === 'undefined' && Object.keys(openchalkDesktop).sort().join() === 'checkForUpdate,ollama,openLibrary,openReleases,voice'"));
  check("the first screen offers no demo and no example text", await w.js("!/demo/i.test(document.body.innerText) && !document.querySelector('[placeholder]')"));
  await w.js(`localStorage.setItem('kept', 'yes'); ${post("/api/demo", {})}.then((x) => void (location.href = '/sets/' + x.id))`);
  await w.until("location.pathname.startsWith('/sets/') && /circuit/i.test(document.body.innerText)");
  const subject = await w.js("location.pathname");
  check("the ready-made subject opens", true);
  check("maths is checked by the engine inside the app", (await w.until(same("(x+1)^2", "x^2+2*x+1"))) === true);

  const deck = fs.readFileSync(path.join(root, "../web/src/lib/anki/fixtures/new.apkg")).toString("base64");
  const taken = await w.js(`(async () => {
    const { id } = await ${post("/api/sets", { title: "From Anki" })};
    const take = async (file) => { const f = new FormData(); f.append('file', file, 'deck.apkg'); return (await fetch('/api/sets/' + id + '/cards/import', { method: 'POST', body: f })).json(); };
    const first = await take(new Blob([Uint8Array.from(atob('${deck}'), (c) => c.charCodeAt(0))]));
    const again = await take(await (await fetch('/api/sets/' + id + '/export?what=cards&format=anki')).blob());
    await fetch('/api/sets/' + id, { method: 'DELETE' });
    return [first.added, first.pictures, first.learned, again.found].join();
  })()`);
  check("a deck from Anki comes in and goes out", taken === "10,2,3,10", taken);

  console.log("Code");
  const press = (text) => `(() => { const b = [...document.querySelectorAll('button')].find((e) => e.textContent.trim() === '${text}' && !e.disabled); b?.click(); return !!b; })()`;
  await w.js("location.href = '/code/reverse-array'").catch(() => {});
  await w.until("location.pathname === '/code/reverse-array'");
  // A press before the page has come to life is lost, so press until it took.
  const pressed = (text, done) => `(${done}) || (${press(text)}, false)`;
  check("Python runs in the window", await w.until(pressed("Run the tests", "/of \\d+ tests pass/.test(document.querySelector('.results h2')?.textContent ?? '')")));
  check("and plays on the board", await w.until(pressed("Watch it run", "Number(document.querySelector('.reel input')?.value) > 0 && !!document.querySelector('.player-board .cells')")));

  await w.js("location.href = '/numericals/disk-scheduling?level=2&q=4'").catch(() => {});
  await w.until("location.pathname === '/numericals/disk-scheduling'");
  check("a numerical is worked out on the board", await w.until(pressed("Work it out on the board", "!!document.querySelector('.worked-out .dg-line') && /cylinders/.test(document.querySelector('.drill-note b')?.textContent ?? '')")));

  console.log("Permissions");
  check("microphone allowed", (await w.js("navigator.mediaDevices.getUserMedia({ audio: true }).then((s) => s.getAudioTracks().length === 1, (e) => e.name)")) === true);
  check("camera refused", (await w.js("navigator.mediaDevices.getUserMedia({ video: true }).then(() => 0, (e) => e.name)")) === "NotAllowedError");
  // Under load Chromium sometimes never answers one of these. No answer is no access, so it is told apart but not a failure.
  const asked = await w.js("Promise.all([Notification.requestPermission(), new Promise((r) => navigator.geolocation.getCurrentPosition(() => r('ok'), (e) => r(e.code)))].map((p) => Promise.race([p, new Promise((r) => setTimeout(() => r('no answer'), 5000))]))).then(String)");
  check("location and notifications refused", /^(denied|no answer),(1|no answer)$/.test(asked) && (await w.js("Notification.permission")) !== "granted", asked);
  await w.js("location.href = 'file:///C:/Windows/win.ini'").catch(() => {});
  await sleep(500);
  check("cannot leave for a file, nor open one", (await w.js("location.origin")) === base && (await w.js("window.open('file:///C:/') === null")));

  console.log("Other programs");
  check("get nothing from the web server", (await answer(`${base}/`)) === 403);
  check("nor with a wrong secret", (await answer(`${base}/api/sets`, { "x-openchalk-launch": "a".repeat(64) })) === 403);
  check("nor from the engine", (await answer(`http://127.0.0.1:${ENGINE}/health`)) === 403);
  const lan = Object.values(os.networkInterfaces()).flat().find((i) => i.family === "IPv4" && !i.internal)?.address;
  check("the network cannot reach it", !lan || typeof (await answer(`http://${lan}:${PORT}/`)) === "string");

  console.log("Models");
  const state = () => w.js("openchalkDesktop.ollama.status().then((s) => s.state)");
  check("finds Ollama", (await state()) === "ready");
  const pulled = await w.js("(async () => { const seen = []; const off = openchalkDesktop.ollama.onProgress((p) => seen.push(p.fraction)); const r = await openchalkDesktop.ollama.pull('qwen3.5:9b'); off(); return r.ok && seen.at(-1) === 1; })()");
  check("downloads a model and shows how far it is", pulled);
  await local.close();
  check("notices that Ollama is gone", ["not-running", "not-installed"].includes(await state()));
  await w.js("location.href = '/'");
  check("the home page offers the next step itself", await w.until("/Ollama is not running|Ollama runs the model/.test(document.body.innerText) && !![...document.querySelectorAll('button')].find((b) => /Start Ollama|Get Ollama/.test(b.textContent))"));
  await w.shot(path.join(work, "home-setup.png"));
  await w.js("location.href = '/settings'");
  await w.until("/Ollama is not running|Ollama runs the model/.test(document.body.innerText)");
  check("Settings offers the next step", true);
  check("and the voice, which is not there yet", (await w.js("openchalkDesktop.voice.status().then((s) => s.state)")) === "missing" && (await w.until("/Download the voice \\(\\d+ MB\\)/.test(document.body.innerText)")));
  await sleep(300);
  await w.shot(path.join(work, "settings.png"));

  const online = await fake("ready", 3233);
  const KEY = "gsk_not_a_real_key_42";
  await w.js(post("/api/settings", { provider: "groq", model: "any", baseUrl: "http://127.0.0.1:3233/v1", apiKey: KEY, under18: false }, "PUT"));
  const works = async () => (await w.js("fetch('/api/settings/test', { method: 'POST' }).then((r) => r.json()).then((x) => x.ok)")) && online.st.auth.at(-1) === `Bearer ${KEY}`;
  check("works with only an API key", await works());
  const leaks = () =>
    fs.readdirSync(home, { recursive: true }).filter((f) => {
      try {
        const b = fs.readFileSync(path.join(home, f));
        return b.includes(KEY) || b.includes(Buffer.from(KEY, "utf16le"));
      } catch {
        return false; // a folder, or held open
      }
    });
  check("the key is not readable in any file", leaks().length === 0, leaks().join());

  console.log("When things stop");
  const second = spawn(exe, [], { env, stdio: "ignore" });
  check("opening it twice keeps one", (await ended(second, 8000)) && child.exitCode === null);
  process.kill(processes().find((p) => /run_engine/.test(p.cmd)).pid);
  await sleep(1500);
  check("a killed engine comes back", (await w.until(same("sin(x)^2+cos(x)^2", "1"))) === true);
  await w.js("window.before = 1");
  process.kill(processes().find((p) => /utility/.test(p.cmd) && /node\.mojom/.test(p.cmd)).pid);
  await sleep(500);
  await w.until(`!window.before && ${atHome}`);
  check("a killed web server comes back", true);

  w.js("window.close()").catch(() => {});
  check("closing the window ends the app", await ended(child));
  await sleep(500);
  check("and leaves nothing running", processes().length === 0);
  const wal = path.join(home, "openchalk.db-wal");
  check("the library is one whole file", !fs.existsSync(wal) || fs.statSync(wal).size === 0);
  check("the key is still not readable", leaks().length === 0, leaks().join());

  console.log("Opening again");
  child = launch();
  w = await attach(3239);
  await w.until(atHome);
  check("the subject is still there", (await w.js(`fetch('${subject}').then((r) => r.status)`)) === 200);
  check("so are the page's own settings, and the key", (await w.js("localStorage.getItem('kept')")) === "yes" && (await works()));
  check("a daily copy was made", fs.readdirSync(path.join(home, "copies")).some((f) => f.startsWith("daily-")));
  // SymPy busy with something hopeless while the app is killed outright.
  w.js(same("factorial(factorial(9))", "factorial(factorial(9))+x")).catch(() => {});
  await sleep(1500);
  execFileSync("taskkill", ["/F", "/PID", String(child.pid)]);
  let left = 1;
  for (let i = 0; i < 40 && left; i++) {
    await sleep(100);
    left = processes().length;
  }
  check("killing the app leaves nothing running", left === 0, left);

  const other = net.createServer((x) => x.end());
  await new Promise((r) => other.listen(PORT, "127.0.0.1", r));
  child = launch();
  w = await attach(3239);
  const said = await w.until("document.getElementById('actions') && !document.getElementById('actions').hidden && document.body.innerText");
  check("a port in use is explained", said.includes(`port ${PORT}`));
  await new Promise((r) => other.close(r));
  w.js("document.getElementById('retry').click()").catch(() => {});
  await w.until(atHome);
  check("and Try again works, with the library intact", (await w.js(`fetch('${subject}').then((r) => r.status)`)) === 200);
  w.js("window.close()").catch(() => {});
  await ended(child);
  await sleep(500);
  check("nothing is left running at the end", processes().length === 0);
  check("the app wrote nothing into its own folder", files() === shipped);
  await online.close();
}

main()
  .catch((e) => check("finished", false, e.stack))
  .finally(() => {
    for (const p of processes()) process.kill(p.pid);
    console.log(failed ? `\n${failed} failed` : "\nAll passed");
    process.exit(failed ? 1 : 0);
  });
