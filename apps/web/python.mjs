/** Puts Python for the Code page where the app can serve it: public/python, which git ignores. Runs before "dev" and "build". */
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

const from = path.dirname(createRequire(import.meta.url).resolve("pyodide/package.json"));
const to = path.join(import.meta.dirname, "public/python");
const { version } = JSON.parse(readFileSync(path.join(from, "package.json"), "utf8"));
const mark = path.join(to, "version.txt");

if (!existsSync(mark) || readFileSync(mark, "utf8") !== version) {
  mkdirSync(to, { recursive: true });
  for (const f of ["pyodide.mjs", "pyodide.asm.mjs", "pyodide.asm.wasm", "python_stdlib.zip"]) copyFileSync(path.join(from, f), path.join(to, f));
  // The list of every package Pyodide offers. We use none of them.
  writeFileSync(path.join(to, "lock.json"), JSON.stringify({ ...JSON.parse(readFileSync(path.join(from, "pyodide-lock.json"), "utf8")), packages: {} }));
  writeFileSync(mark, version);
}
