/**
 * Lays out everything the packager puts beside the app: the built web app and a trimmed Python for the maths checks.
 * First build the web app from the repo root with OPENCHALK_STANDALONE=1 npm run build.
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { licenses } from "../../web/licenses.mjs";
import { PYTHON } from "./python.mjs";

const app = path.join(import.meta.dirname, "..");
const repo = path.join(app, "../..");
const stage = path.join(app, "stage");
const cache = path.join(repo, ".cache/desktop");
const drop = (...p) => rmSync(path.join(...p), { recursive: true, force: true });
const copy = (from, to, options) => cpSync(from, to, { recursive: true, ...options });
mkdirSync(cache, { recursive: true });
rmSync(stage, { recursive: true, force: true });

/* ---------- the web app ---------- */

const next = path.join(repo, "apps/web/.next");
const web = path.join(stage, "web");
if (!existsSync(path.join(next, "standalone"))) throw new Error("Build the web app first: OPENCHALK_STANDALONE=1 npm run build");
// Next also puts the source files there; the server needs only these.
for (const f of ["node_modules", "apps/web/.next", "apps/web/server.js", "apps/web/package.json"]) copy(path.join(next, "standalone", f), path.join(web, f));
copy(path.join(next, "static"), path.join(web, "apps/web/.next/static"));
copy(path.join(repo, "apps/web/public"), path.join(web, "apps/web/public"));
// Nothing uses next/image, so the image library (and its LGPL libvips) can stay out.
drop(web, "node_modules/@img");
drop(web, "node_modules/sharp");
writeFileSync(path.join(web, "apps/web/LICENSES.txt"), licenses());
for (const f of readdirSync(web, { recursive: true })) if (/\.db(-wal|-shm)?$|openchalk-backup$/.test(f)) throw new Error(`A student's library got into the build: ${f}`);

/* ---------- Python ---------- */

const archive = path.join(cache, "python.tar.gz");
const hash = () => createHash("sha256").update(readFileSync(archive)).digest("hex");
if (!existsSync(archive) || hash() !== PYTHON.sha256) {
  console.log("Downloading Python");
  const res = await fetch(PYTHON.url);
  if (!res.ok) throw new Error(`Python could not be downloaded (${res.status}).`);
  writeFileSync(archive, Buffer.from(await res.arrayBuffer()));
}
if (hash() !== PYTHON.sha256) throw new Error("The Python download does not match its hash.");
// Windows' own tar: another one on the PATH may read "D:" as the name of a computer.
const tar = process.platform === "win32" ? path.join(process.env.SystemRoot, "System32/tar.exe") : "tar";
execFileSync(tar, ["-xzf", archive, "-C", stage]);
const root = path.join(stage, "python");
const exe = path.join(root, "python.exe");
const python = (...args) => execFileSync(exe, ["-I", "-B", ...args], { stdio: "inherit", env: { ...process.env, PIP_CACHE_DIR: path.join(cache, "pip"), PIP_DISABLE_PIP_VERSION_CHECK: "1" } });
python("-m", "pip", "install", "--quiet", "--no-warn-script-location", "--no-compile", "--require-hashes", "--only-binary", ":all:", "-r", path.join(app, "requirements.txt"));

const packages = path.join(root, "Lib/site-packages");
copy(path.join(repo, "services/engine/openchalk_engine"), path.join(packages, "openchalk_engine"), { filter: (f) => !f.includes("__pycache__") });
copy(path.join(app, "src/run_engine.py"), path.join(root, "run_engine.py"));

for (const d of ["include", "libs", "Scripts", "tcl", "pythonw.exe"]) drop(root, d);
for (const d of ["test", "idlelib", "ensurepip", "tkinter", "turtledemo", "lib2to3", "venv", "turtle.py"]) drop(root, "Lib", d);
for (const f of readdirSync(path.join(root, "DLLs"))) if (/^(_tkinter|tcl86t|tk86t|zlib1|_test.*|_ctypes_test)\.(pyd|dll)$/.test(f)) drop(root, "DLLs", f);
for (const f of readdirSync(packages)) if (/^pip(-|$)/.test(f)) drop(packages, f);
for (const e of readdirSync(packages, { recursive: true, withFileTypes: true })) if (e.isDirectory() && /^(tests|benchmarks)$/.test(e.name)) drop(e.parentPath, e.name);
for (const e of readdirSync(root, { recursive: true, withFileTypes: true })) if (e.name === "__pycache__" || e.name.endsWith(".pdb")) drop(e.parentPath, e.name);
// The install folder is read-only in a Store package, so compile now and never check dates.
try {
  python("-m", "compileall", "-q", "-f", "--invalidation-mode", "unchecked-hash", path.join(root, "Lib"), path.join(root, "run_engine.py"));
} catch {
  console.log("Some library files could not be compiled ahead; they still run.");
}
python("-c", "from openchalk_engine.main import app; print('The engine loads')");
