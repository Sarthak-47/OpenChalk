/**
 * The voice in the packaged app, for real: 660 MB from the internet, stopped once on the way, then used.
 *   node test/voice.cjs [recording.mp3 or .mp4 ...]
 */
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const { attach } = require("./window.cjs");

const root = path.join(__dirname, "..");
const exe = path.join(root, "out/win-unpacked/OpenChalk.exe");
const work = path.join(root, "../../.cache/desktop-voice");
fs.rmSync(work, { recursive: true, force: true });
fs.mkdirSync(work, { recursive: true });
const env = { ...process.env, OPENCHALK_HOME: path.join(work, "a student's library"), OPENCHALK_PORT: "3240", OPENCHALK_ENGINE_PORT: "3241", OLLAMA_HOST: "127.0.0.1:3242" };
delete env.ELECTRON_RUN_AS_NODE;

let failed = 0;
function check(name, ok, detail = "") {
  if (!ok) failed++;
  console.log(`${ok ? "  ok  " : "  FAIL"} ${name}${detail === "" ? "" : `  [${detail}]`}`);
}
const SAID = "The voltage across the load resistor is six volts.";

async function main() {
  const child = spawn(exe, ["--remote-debugging-port=3249"], { env, stdio: "ignore" });
  try {
    const w = await attach(3249);
    await w.until("location.port === '3240' && document.readyState === 'complete' && document.body.innerText.includes('OpenChalk')", 60_000);
    await w.js("location.href = '/settings'");
    await w.until("/Download the voice/.test(document.body.innerText)");
    const press = (t) => w.js(`[...document.querySelectorAll('#voice button')].find((b) => b.textContent.includes(${JSON.stringify(t)})).click()`);
    await press("Download the voice");
    await w.until("document.querySelector('#voice progress')?.value > 0.15", 120_000);
    await press("Stop");
    check("stopping keeps what came", Boolean(await w.until("/Carry on \\(\\d+ MB left\\)/.test(document.querySelector('#voice').innerText)")), await w.js("document.querySelector('#voice .primary').innerText"));
    const t = performance.now();
    await press("Carry on");
    await w.until("/^On\\./m.test(document.querySelector('#voice').innerText) || document.querySelector('#voice [role=alert]')", 600_000);
    const alert = await w.js("document.querySelector('#voice [role=alert]')?.innerText ?? ''");
    check("the rest arrives and the engine offers it", !alert, alert || `${Math.round((performance.now() - t) / 1000)} s`);

    const heard = await w.js(`(async () => {
      const speak = await fetch('/api/engine/tts', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: ${JSON.stringify(SAID)} }) }).then((r) => r.json());
      const wav = Uint8Array.from(atob(speak.audio), (c) => c.charCodeAt(0));
      const r = await fetch('/api/engine/stt', { method: 'POST', headers: { 'content-type': 'audio/wav' }, body: wav }).then((r) => r.json());
      return { words: speak.words.length, text: r.text };
    })()`);
    check("it speaks, and understands what it said", heard.words === 9 && /voltage across the load resistor is (six|6) volts/i.test(heard.text), heard.text);

    for (const file of process.argv.slice(2)) {
      const data = fs.readFileSync(file).toString("base64");
      const out = await w.js(`(async () => {
        const set = await fetch('/api/sets', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ title: 'Voice' }) }).then((r) => r.json());
        const form = new FormData();
        form.append('files', new File([Uint8Array.from(atob('${data}'), (c) => c.charCodeAt(0))], ${JSON.stringify(path.basename(file))}));
        return (await fetch('/api/sets/' + set.id + '/sources', { method: 'POST', body: form })).text();
      })()`);
      check(`a recording becomes a source: ${path.basename(file)}`, /passages\)/.test(out) && !/"error"/.test(out), out.trim().split("\n").at(-1).slice(0, 200));
    }
    w.js("window.close()").catch(() => {});
  } finally {
    await new Promise((r) => setTimeout(r, 3000));
    if (child.exitCode === null) child.kill();
  }
}

main()
  .catch((e) => check("finished", false, e.stack))
  .finally(() => {
    console.log(failed ? `\n${failed} failed` : "\nAll passed");
    process.exit(failed ? 1 : 0);
  });
