/**
 * Makes the files behind checked maths on the website: Python (Pyodide), the parts of SymPy the engine
 * uses, and the engine's own two files. They land in .cache/maths/<version>, and only change with their sources.
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { gzipSync } from "node:zlib";
import { numpy } from "../../numpy.mjs";

const here = import.meta.dirname;
const repo = path.join(here, "../../../..");
const pyodide = path.dirname(createRequire(import.meta.url).resolve("pyodide/package.json"));
const engine = path.join(repo, "services/engine/openchalk_engine");
// The Windows app ships these too, so both editions check with the same SymPy.
const locked = path.join(repo, "apps/desktop/requirements.txt");

async function wheel(name) {
  const [, version, hashes] = readFileSync(locked, "utf8").match(new RegExp(`^${name}==(\\S+) ((?:\\\\\\r?\\n\\s+--hash=\\S+\\s*)+)`, "m"));
  const file = path.join(repo, ".cache/maths", `${name}-${version}.whl`);
  const good = (bytes) => hashes.includes(createHash("sha256").update(bytes).digest("hex"));
  if (existsSync(file) && good(readFileSync(file))) return readFileSync(file);
  const { urls } = await fetch(`https://pypi.org/pypi/${name}/${version}/json`).then((r) => r.json());
  const bytes = Buffer.from(await fetch(urls.find((u) => u.packagetype === "bdist_wheel").url).then((r) => r.arrayBuffer()));
  if (!good(bytes)) throw new Error(`${name} ${version} does not match its hash.`);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, bytes);
  return bytes;
}

/** Builds them if needed. Gives the folder and its version, which goes into the address so that old copies are never mixed in. */
export async function maths() {
  const own = ["build.mjs", "pack.py", "bridge.py", "used.json"].map((f) => path.join(here, f));
  const ours = ["__init__.py", "compute.py", "mathcheck.py"].map((f) => path.join(engine, f));
  const sum = createHash("sha256");
  // Line endings differ between a checkout on Windows and one on Linux.
  for (const f of [...own, ...ours, locked, path.join(here, "../../numpy.mjs"), path.join(pyodide, "package.json")]) sum.update(readFileSync(f, "utf8").replaceAll("\r\n", "\n"));
  const version = sum.digest("hex").slice(0, 12);
  const dir = path.join(repo, ".cache/maths", version);
  if (existsSync(dir)) return { dir, version };

  console.log("Packing Python and SymPy for the website");
  const { loadPyodide } = await import("pyodide");
  const py = await loadPyodide({ env: { PYTHONHASHSEED: "0", HOME: "/home/pyodide" } });
  for (const name of ["sympy", "mpmath"]) py.unpackArchive(new Uint8Array(await wheel(name)), "zip", { extractDir: "/packages" });
  const terms = ["Pyodide (MPL-2.0): https://github.com/pyodide/pyodide\nPython (PSF-2.0): https://docs.python.org/3/license.html", `numpy\n\n${readFileSync(path.join(here, "../../public/code/NUMPY-LICENSE.txt"), "utf8").trim()}`];
  for (const name of ["sympy", "mpmath"]) terms.push(py.runPython(`import glob\n"\\n\\n".join(open(f, encoding="utf8").read() for f in glob.glob("/packages/${name}-*.dist-info/**/LICENSE*", recursive=True))`));
  py.FS.mkdirTree("/engine/openchalk_engine");
  for (const f of ours) py.FS.writeFile(`/engine/openchalk_engine/${path.basename(f)}`, new Uint8Array(readFileSync(f)));
  py.FS.writeFile("/engine/bridge.py", new Uint8Array(readFileSync(path.join(here, "bridge.py"))));
  py.runPython(readFileSync(path.join(here, "pack.py"), "utf8"));
  py.globals.get("build")(readFileSync(path.join(here, "used.json"), "utf8"));

  const tmp = `${dir}-${process.pid}`;
  mkdirSync(tmp, { recursive: true });
  const put = (name, bytes) => writeFileSync(path.join(tmp, name), bytes);
  for (const f of ["pyodide.mjs", "pyodide.asm.mjs", "pyodide.asm.wasm"]) put(f, readFileSync(path.join(pyodide, f)));
  // The list of every package Pyodide offers. We use none of them.
  put("lock.json", JSON.stringify({ ...JSON.parse(readFileSync(path.join(pyodide, "pyodide-lock.json"), "utf8")), packages: {} }));
  // All of Python's own library and numpy, for the Code pages. Loaded only there, numpy only by programs that ask for it.
  put("numpy.zip", await numpy());
  put("python_stdlib.zip", readFileSync(path.join(pyodide, "python_stdlib.zip")));
  // Few hosts compress a zip on the way, so these two come compressed.
  for (const f of ["library", "app"]) put(`${f}.gz`, gzipSync(py.FS.readFile(`/${f}.zip`), { level: 9 }));
  put("licenses.txt", `${terms.join(`\n\n${"-".repeat(80)}\n`)}\n`);
  put("rest.zip", py.FS.readFile("/rest.zip"));
  rmSync(dir, { recursive: true, force: true });
  renameSync(tmp, dir);
  return { dir, version };
}
