/** The voice: speaking, listening and reading lecture recordings. Fetched by voice_pack.py when the student asks. */
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

/** `list` is voice_pack.json. The sizes are the whole download and what is still missing from it. */
function sizes(folder, list) {
  const files = JSON.parse(fs.readFileSync(list, "utf8")).files;
  const there = (p, size) => { try { return fs.statSync(p).size === size; } catch { return false; } };
  const left = files.filter((f) => !(f.kind === "model" ? there(path.join(folder, f.to), f.size) : there(path.join(folder, "download", f.url.split("/").at(-1)), f.size)));
  const sum = (a) => a.reduce((n, f) => n + f.size, 0);
  return { total: sum(files), left: sum(left) };
}

/** Runs the installer. Stopping it keeps what has arrived. */
function install(command, args, onProgress = () => {}, signal) {
  return new Promise((resolve) => {
    const child = spawn(command, args, { windowsHide: true, stdio: ["ignore", "pipe", "pipe"], signal });
    let error = "";
    let trouble = "";
    let buf = "";
    child.stdout.on("data", (d) => {
      buf += d;
      const lines = buf.split("\n");
      buf = lines.pop();
      for (const line of lines) {
        const ev = JSON.parse(line);
        if (ev.error) error = ev.error;
        else onProgress(ev);
      }
    });
    child.stderr.on("data", (d) => { trouble = `${trouble}${d}`.slice(-2000); });
    child.on("error", (e) => { if (!signal?.aborted) error = `The download could not start (${e.code ?? e.message}).`; });
    child.on("close", (code) => {
      if (signal?.aborted) resolve({ ok: false, cancelled: true });
      else resolve(code === 0 ? { ok: true } : { ok: false, error: error || "The voice could not be set up. Try again.", trouble });
    });
  });
}

module.exports = { sizes, install };
