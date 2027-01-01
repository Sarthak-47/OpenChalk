/**
 * A student's Python, in a worker of its own: no page, no network, no library. The page ends this worker
 * when a program runs too long. Told where Python is through its address: worker.js?python=/python/
 */
const at = new URL(new URL(self.location.href).searchParams.get("python"), self.location.origin);
// Only this site's own files.
if (at.origin !== self.location.origin) throw new Error("Python must come from here.");
// Kept for numpy. The student's code finds no fetch of its own.
const get = self.fetch.bind(self);
const MOST = 384 * 1024 * 1024;

// At this size Python sees a MemoryError, rather than the phone closing the tab.
const { grow } = WebAssembly.Memory.prototype;
WebAssembly.Memory.prototype.grow = function (pages) {
  if (this.buffer.byteLength + Number(pages) * 65536 > MOST) throw new RangeError("over the memory limit");
  return grow.call(this, pages);
};

// When the browser refuses the WebAssembly file, Pyodide logs it and then waits for ever.
const refused = new Promise((_, reject) => {
  for (const name of ["instantiateStreaming", "instantiate"]) {
    const real = WebAssembly[name];
    WebAssembly[name] = (...a) =>
      real.apply(WebAssembly, a).catch((e) => {
        reject(e);
        throw e;
      });
  }
});
refused.catch(() => {});

let py;
async function start() {
  const ours = Promise.all(["tracer.py", "sqlsteps.py"].map(async (f) => [f, await (await fetch(new URL(f, self.location.href))).text()]));
  ours.catch(() => {});
  const { loadPyodide } = await import(new URL("pyodide.mjs", at).href);
  // An empty "js" module: the student's code gets no way to the page's own address.
  py = await loadPyodide({ indexURL: at.href, stdLibURL: new URL("python_stdlib.zip", at).href, lockFileURL: new URL("lock.json", at).href, jsglobals: {}, env: { HOME: "/home/pyodide" } });
  for (const [f, text] of await ours) py.FS.writeFile(`/home/pyodide/${f}`, text);
  const handle = py.runPython("import sys\nsys.path.insert(0, '/home/pyodide')\nimport tracer, sqlsteps, heapq, collections, random, math, itertools, functools, bisect, string\nsys.path.remove('/home/pyodide')\ntracer.JOBS.update(sqlsteps.JOBS)\ntracer.handle");
  for (let o = self; o; o = Object.getPrototypeOf(o))
    for (const name of ["fetch", "XMLHttpRequest", "WebSocket", "WebTransport", "EventSource", "indexedDB", "caches", "importScripts", "BroadcastChannel", "Worker", "navigator"]) {
      try {
        delete o[name];
      } catch {
        /* this browser keeps it */
      }
      if (name in self) Object.defineProperty(self, name, { value: undefined, configurable: true });
    }
  return handle;
}

const post = self.postMessage.bind(self);
const ready = Promise.race([start(), refused]);
ready.then(
  () => post({ ready: true }),
  (e) => post({ ready: false, error: String(e?.message ?? e).slice(-600) }),
);

async function numpy() {
  const r = await get(new URL("numpy.zip", at));
  if (!r.ok) throw new Error(`numpy: ${r.status}`);
  py.unpackArchive(new Uint8Array(await r.arrayBuffer()), "wheel");
  py.runPython("import numpy");
}

self.onmessage = async ({ data }) => {
  if (data.numpy) {
    try {
      await ready;
      await numpy();
      post({ numpy: true });
    } catch (e) {
      post({ numpy: false, error: String(e?.message ?? e).slice(-300) });
    }
    return;
  }
  try {
    const handle = await ready;
    post({ id: data.id, out: handle(data.job, (n) => post({ id: data.id, at: n })) });
  } catch (e) {
    // Out of stack or memory: this Python is no longer usable, and the page starts another.
    post({ id: data.id, broken: String(e?.message ?? e).slice(0, 300) });
  }
};
