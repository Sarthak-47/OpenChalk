// Memory and graphics memory, from sources that tell the truth on Windows.
// Win32_VideoController.AdapterRAM is a 32-bit number and stops at 4 GB, so it is not used.
const os = require("node:os");
const path = require("node:path");
const { execFile } = require("node:child_process");

const GB = 1024 ** 3;
const run = (file, args) => new Promise((r) => execFile(file, args, { windowsHide: true, timeout: 4000, maxBuffer: 4e6 }, (e, out) => r(e ? "" : String(out))));
const DISPLAY = "HKLM\\SYSTEM\\CurrentControlSet\\Control\\Class\\{4d36e968-e325-11ce-bfc1-08002be10318}";

/** reg.exe prints a REG_QWORD in hex; some drivers store it as REG_BINARY, little-endian. */
function parseReg(text) {
  const gpus = [];
  for (const block of text.split(/\r?\n(?=HKEY_)/)) {
    const name = /DriverDesc\s+REG_SZ\s+(.+)/.exec(block)?.[1].trim();
    const m = /HardwareInformation\.qwMemorySize\s+REG_(QWORD|BINARY)\s+(\S+)/.exec(block);
    if (!name || !m) continue;
    const bytes = m[1] === "QWORD" ? Number(m[2]) : Number(Buffer.from(m[2].padEnd(16, "0").slice(0, 16), "hex").readBigUInt64LE());
    if (bytes > 0 && !gpus.some((g) => g.name === name && g.vram === bytes)) gpus.push({ name, vram: bytes, source: "registry" });
  }
  return gpus;
}
function parseSmi(text) {
  return text.trim().split(/\r?\n/).filter(Boolean).map((l) => l.split(",").map((s) => s.trim())).filter((c) => Number(c[1]) > 0)
    .map(([name, total, free]) => ({ name, vram: Number(total) * 1024 ** 2, free: Number(free) * 1024 ** 2, source: "nvidia-smi" }));
}

async function hardware() {
  const base = { ram: os.totalmem(), freeRam: os.freemem(), gpus: [] };
  if (process.platform !== "win32") return base;
  const sys = path.join(process.env.SystemRoot ?? "C:\\Windows", "System32");
  const [smi, reg] = await Promise.all([
    run(path.join(sys, "nvidia-smi.exe"), ["--query-gpu=name,memory.total,memory.free", "--format=csv,noheader,nounits"]),
    // One key per adapter. Searching the whole branch with /s took over 4 seconds.
    Promise.all(Array.from({ length: 8 }, (_, i) => run(path.join(sys, "reg.exe"), ["query", `${DISPLAY}\\000${i}`]))).then((r) => r.join("\r\n")),
  ]);
  const nvidia = parseSmi(smi);
  return { ...base, gpus: [...nvidia, ...parseReg(reg).filter((g) => !(nvidia.length && /nvidia/i.test(g.name)))] };
}

/** A starting point, not a promise: 16k context needs room on top of the model file. */
function chooseModel({ ram, gpus }) {
  const vram = Math.max(0, ...gpus.map((g) => g.vram)) / GB;
  const mem = ram / GB;
  if (vram >= 7.5) return { model: "qwen3.5:9b", download: 6.6e9, speed: "fast", why: "Fits your graphics card." };
  if (vram >= 3.5) return { model: "qwen3.5:4b", download: 3.4e9, speed: "medium", why: "Fits, or nearly fits, your graphics card." };
  if (mem >= 15) return { model: "qwen3.5:4b", download: 3.4e9, speed: "slow", why: "Runs on the processor, so answers take a while. An online service is faster." };
  if (mem >= 7.5) return { model: "qwen3.5:2b", download: 2.7e9, speed: "slow", why: "Small, so it makes more mistakes. An online service is better on this computer." };
  return { model: null, speed: "none", why: "This computer has too little memory for a model of its own. Use an online service instead." };
}

module.exports = { hardware, chooseModel, parseReg, parseSmi };
