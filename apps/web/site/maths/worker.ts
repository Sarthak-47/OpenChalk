import type { PyodideInterface } from "pyodide";

/** Runs the engine's compute.py and mathcheck.py in Python inside the browser. One question at a time; see engine.web.ts. */
const base = new URL(`${import.meta.env.BASE_URL}maths/${__MATHS__}/`, self.location.origin).href;
const MOST = 512 * 1024 * 1024;

// At this size Python sees a MemoryError, rather than the phone closing the tab.
const { grow } = WebAssembly.Memory.prototype;
WebAssembly.Memory.prototype.grow = function (pages) {
  if (this.buffer.byteLength + Number(pages) * 65536 > MOST) throw new RangeError("over the memory limit for maths");
  return grow.call(this, pages);
};

// When the browser refuses the WebAssembly file, Pyodide logs it and then waits for ever.
const refused = new Promise<never>((_, reject) => {
  for (const name of ["instantiateStreaming", "instantiate"] as const) {
    const real = WebAssembly[name] as (...a: unknown[]) => Promise<unknown>;
    Object.assign(WebAssembly, {
      [name]: (...a: unknown[]) =>
        real.apply(WebAssembly, a).catch((e) => {
          reject(e);
          throw e;
        }),
    });
  }
});
refused.catch(() => {});

async function unzipped(name: string): Promise<Blob> {
  const res = await fetch(base + name);
  if (!res.ok || !res.body) throw new Error(`${name}: ${res.status}`);
  return new Response(res.body.pipeThrough(new DecompressionStream("gzip"))).blob();
}

let py: PyodideInterface;
/** Python asked for a module outside the small bundle: fetch the others, once. A worker may wait for it. */
function fetchRest(): boolean {
  const x = new XMLHttpRequest();
  x.open("GET", `${base}rest.zip`, false);
  x.responseType = "arraybuffer";
  x.send();
  if (x.status !== 200) return false;
  py.FS.writeFile("/rest.zip", new Uint8Array(x.response as ArrayBuffer));
  return true;
}
Object.assign(self, { fetchRest });

const START = `
import sys, zipimport

class Rest:
    here = False

    def find_spec(self, name, path=None, target=None):
        top = name.partition(".")[0]
        if top in sys.builtin_module_names or (top not in ("sympy", "mpmath") and top not in sys.stdlib_module_names):
            return None
        if not self.here:
            import js
            if not js.fetchRest():
                return None
            self.here = True
        folder = "/".join(["/rest.zip", *name.split(".")[:-1]])
        try:
            return zipimport.zipimporter(folder).find_spec(name)
        except zipimport.ZipImportError:
            return None

sys.path.insert(0, "/app.zip")
sys.meta_path.append(Rest())
import bridge
bridge.warm()
bridge.handle
`;

async function start() {
  const app = unzipped("app.gz");
  app.catch(() => {});
  const library = URL.createObjectURL(await unzipped("library.gz"));
  const { loadPyodide } = (await import(/* @vite-ignore */ `${base}pyodide.mjs`)) as typeof import("pyodide");
  py = await loadPyodide({ indexURL: base, stdLibURL: library, lockFileURL: `${base}lock.json`, env: { PYTHONHASHSEED: "0", HOME: "/home/pyodide" } });
  py.FS.writeFile("/app.zip", new Uint8Array(await (await app).arrayBuffer()));
  return py.runPython(START) as (job: string, args: string) => string;
}

const ready = Promise.race([start(), refused]);
ready.then(
  () => postMessage({ ready: true }),
  (e) => postMessage({ ready: false, error: String(e?.message ?? e).slice(-600) }),
);

self.onmessage = async ({ data }: MessageEvent<{ id: number; job: string; args: unknown[] }>) => {
  try {
    const out = JSON.parse((await ready)(data.job, JSON.stringify(data.args)));
    postMessage({ id: data.id, ...out, memory: (py as unknown as { _module: { HEAP8: Int8Array } })._module.HEAP8.length });
  } catch (e) {
    // Out of stack or memory: this Python is no longer usable, and the caller starts another.
    postMessage({ id: data.id, ok: false, broken: true, error: String((e as Error)?.message ?? e).slice(0, 300) });
  }
};
