/** numpy, built for Python in the browser by the Pyodide project: fetched once, and only used if its hash is the one in Pyodide's own list. */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

const from = path.dirname(createRequire(import.meta.url).resolve("pyodide/package.json"));
const json = (f) => JSON.parse(readFileSync(path.join(from, f), "utf8"));
const good = (bytes, hash) => createHash("sha256").update(bytes).digest("hex") === hash;

export async function numpy() {
  const { file_name: name, sha256 } = json("pyodide-lock.json").packages.numpy;
  const file = path.join(import.meta.dirname, "../../.cache/python", name);
  if (existsSync(file) && good(readFileSync(file), sha256)) return readFileSync(file);
  const r = await fetch(`https://cdn.jsdelivr.net/pyodide/v${json("package.json").version}/full/${name}`);
  if (!r.ok) throw new Error(`numpy could not be fetched: ${r.status}`);
  const bytes = Buffer.from(await r.arrayBuffer());
  if (!good(bytes, sha256)) throw new Error(`${name} does not match its hash.`);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, bytes);
  return bytes;
}
