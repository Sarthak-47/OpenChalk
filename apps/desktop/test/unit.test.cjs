const test = require("node:test");
const assert = require("node:assert/strict");
const net = require("node:net");
const ollama = require("../src/ollama.cjs");
const { chooseModel, parseReg, parseSmi } = require("../src/hardware.cjs");
const { newer } = require("../src/updates.cjs");
const { fake } = require("./fake-ollama.cjs");

const PORT = 3232;
const url = `http://127.0.0.1:${PORT}`;
const GB = 1024 ** 3;

async function against(mode, work) {
  const f = await fake(mode, PORT);
  try {
    await work(f);
  } finally {
    await f.close();
  }
}

test("OLLAMA_HOST in all its forms", () => {
  const forms = {
    "": "http://127.0.0.1:11434",
    "0.0.0.0": "http://127.0.0.1:11434",
    "0.0.0.0:9000": "http://127.0.0.1:9000",
    "pc:1234": "http://pc:1234",
    ":5555": "http://127.0.0.1:5555",
    "https://x.example": "https://x.example",
    "http://10.0.0.2": "http://10.0.0.2:11434",
  };
  for (const [given, wanted] of Object.entries(forms)) assert.equal(ollama.baseUrl(given), wanted, given);
});

test("nothing is listening", async () => {
  assert.equal((await ollama.detect({ url, dir: null })).state, "not-installed");
  assert.equal((await ollama.detect({ url, dir: "C:\\x" })).state, "not-running");
});

for (const [mode, state] of [["ready", "ready"], ["empty", "no-models"], ["other", "port-conflict"], ["hang", "not-responding"]])
  test(`a server that is ${mode}`, () => against(mode, async () => assert.equal((await ollama.detect({ url })).state, state)));

test("the port is held by something that is not HTTP", async () => {
  const s = net.createServer((c) => {
    c.on("error", () => {});
    c.write("SSH-2.0-x\r\n");
    setTimeout(() => c.destroy(), 50);
  });
  await new Promise((r) => s.listen(PORT, "127.0.0.1", r));
  try {
    assert.equal((await ollama.detect({ url })).state, "port-conflict");
  } finally {
    await new Promise((r) => s.close(r));
  }
});

test("downloading a model", () =>
  against("empty", async (f) => {
    const pull = (model, onProgress, signal) => ollama.pull(model, onProgress, signal, { url });
    const seen = [];
    assert.deepEqual(await pull("qwen3.5:4b", (p) => seen.push(p.fraction)), { ok: true });
    assert.ok(seen.length > 10 && seen.at(-1) === 1, "reports as it goes");
    assert.ok(seen.every((x, i) => i === 0 || x >= seen[i - 1]), "never goes backwards");
    assert.equal((await ollama.detect({ url })).state, "ready");

    assert.match((await pull("missing:1b")).error, /does not exist/);
    assert.match((await pull("full:1b")).error, /not enough space/);
    assert.match((await pull("drop:1b")).error, /carry on/);
    await assert.rejects(pull("bad name; rm"), /not a model name/);

    const stop = new AbortController();
    await new Promise((r) => setTimeout(r, 100)); // the dropped one is counted a moment later
    const before = f.st.aborted;
    assert.deepEqual(await pull("slow:1b", (p) => p.fraction > 0.3 && stop.abort(), stop.signal), { ok: false, cancelled: true });
    await new Promise((r) => setTimeout(r, 100));
    assert.equal(f.st.aborted, before + 1);
  }));

test("graphics memory, and the model that fits it", () => {
  const reg = [
    "",
    "HKEY_LOCAL_MACHINE\\x\\0000",
    "    DriverDesc    REG_SZ    AMD Radeon RX 7600",
    "    HardwareInformation.qwMemorySize    REG_QWORD    0x1fe000000",
    "",
    "HKEY_LOCAL_MACHINE\\x\\0001",
    "    DriverDesc    REG_SZ    Intel(R) Arc",
    "    HardwareInformation.qwMemorySize    REG_BINARY    0000008000000000",
    "",
  ].join("\r\n");
  const gpus = parseReg(reg);
  assert.deepEqual(gpus.map((g) => g.vram), [0x1fe000000, 2 * GB]);
  assert.equal(parseSmi("NVIDIA GeForce RTX 4070 Laptop GPU, 8188, 7000\r\n")[0].vram, 8188 * 1024 ** 2);
  assert.equal(chooseModel({ ram: 16 * GB, gpus }).model, "qwen3.5:9b");
  assert.equal(chooseModel({ ram: 7.8 * GB, gpus: [] }).model, "qwen3.5:2b");
  assert.equal(chooseModel({ ram: 4 * GB, gpus: [] }).model, null);
});

test("which version is newer", () => {
  assert.ok(newer("v1.10.0", "1.9.9"));
  assert.ok(!newer("v1.0.0", "1.0.0"));
  assert.ok(!newer("v0.9.9", "1.0.0"));
});

test("the voice download reports progress, errors and a stop", async () => {
  const { install, sizes } = require("../src/voice.cjs");
  const run = (code, ...rest) => install(process.execPath, ["-e", code], ...rest);
  const seen = [];
  assert.deepEqual(await run("console.log(JSON.stringify({status:'downloading',fraction:.5})); console.log(JSON.stringify({status:'done',fraction:1}))", (p) => seen.push(p.fraction)), { ok: true });
  assert.deepEqual(seen, [0.5, 1]);
  assert.equal((await run("console.log(JSON.stringify({error:'The disk is full.'})); process.exitCode = 1")).error, "The disk is full.");
  assert.match((await run("throw new Error('x')")).error, /Try again/);
  assert.match((await install("no-such-program", [])).error, /could not start/);
  const stop = new AbortController();
  setTimeout(() => stop.abort(), 100);
  assert.deepEqual(await run("setTimeout(() => {}, 60000)", undefined, stop.signal), { ok: false, cancelled: true });
  const { total, left } = sizes("no-such-folder", require("node:path").join(__dirname, "../../../services/engine/openchalk_engine/voice_pack.json"));
  assert.ok(total > 6e8 && left === total);
});
