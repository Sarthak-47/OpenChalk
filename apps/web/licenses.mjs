/**
 * The licenses of every npm package that ends up in a build, as one text. Both the website and the desktop app ship it.
 *   node licenses.mjs <file to write>
 */
import { execSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";

/** Tools that npm installs beside the app but that no build contains. */
const NOT_SHIPPED = /^(@img\/|sharp$|@next\/swc-)/;

export function licenses() {
  const folders = execSync("npm ls --omit=dev --all --parseable", { cwd: import.meta.dirname, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).split(/\r?\n/);
  const texts = new Map();
  for (const dir of new Set(folders.filter((f) => f.includes("node_modules")))) {
    if (!existsSync(path.join(dir, "package.json"))) continue; // optional, for another system
    const p = JSON.parse(readFileSync(path.join(dir, "package.json"), "utf8"));
    if (!p.name || NOT_SHIPPED.test(p.name)) continue;
    const files = readdirSync(dir).filter((f) => /^(licen[cs]e|copying|notice)/i.test(f) && !/\.(js|json)$/.test(f));
    const terms = typeof p.license === "string" ? p.license : (p.license?.type ?? "see its page");
    const author = typeof p.author === "string" ? p.author : p.author?.name;
    const body = files.map((f) => readFileSync(path.join(dir, f), "utf8").trim()).join("\n\n") || `Licensed under ${terms}.${author ? ` Copyright ${author}.` : ""}`;
    texts.set(`${p.name} ${p.version} (${terms})`, body);
  }
  // Next brings its own copies of some packages.
  const inside = createRequire(import.meta.url).resolve("next/package.json").replace(/package\.json$/, "dist/compiled");
  for (const f of readdirSync(inside, { recursive: true })) {
    if (/(^|[\\/])licen[cs]e(\.\w+)?$/i.test(f)) texts.set(`${path.dirname(f).replaceAll("\\", "/")}, inside next`, readFileSync(path.join(inside, f), "utf8").trim());
  }
  texts.set("Figtree, Caveat Brush, Architects Daughter and Kalam fonts (OFL-1.1)", readFileSync(path.join(import.meta.dirname, "src/app/fonts/OFL.txt"), "utf8").trim());
  texts.set("Pyodide, for the Code pages (MPL-2.0)", "Its source is at https://github.com/pyodide/pyodide");
  texts.set("Python, inside Pyodide (PSF-2.0)", readFileSync(path.join(import.meta.dirname, "public/code/PYTHON-LICENSE.txt"), "utf8").trim());
  texts.set("numpy, for the Code pages (BSD-3-Clause)", readFileSync(path.join(import.meta.dirname, "public/code/NUMPY-LICENSE.txt"), "utf8").trim());
  const line = "-".repeat(80);
  return `OpenChalk contains these packages.\n\n${[...texts].sort(([a], [b]) => a.localeCompare(b)).map(([name, body]) => `${line}\n${name}\n\n${body}\n`).join("\n")}`;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) writeFileSync(process.argv[2], licenses());
