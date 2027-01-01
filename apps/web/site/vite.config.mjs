import { copyFileSync, cpSync, existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, normalizePath } from "vite";
import { licenses } from "../licenses.mjs";
import { csp } from "./csp.mjs";
import { maths } from "./maths/build.mjs";

/**
 * The website: the same pages, routes and lib/ as the app, with no server.
 * They run in a worker beside a SQLite file kept by the browser.
 */
const site = path.dirname(fileURLToPath(import.meta.url));
const root = path.dirname(site);
const src = path.join(root, "src");
const isClient = (code) => /^\s*(?:\/\*[\s\S]*?\*\/\s*)*["']use client["']/.test(code);
const walk = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]));
const idOf = (file) => normalizePath(path.relative(root, file));
const shims = { "next/link": "link.tsx", "next/navigation": "navigation.ts", "next/headers": "headers.ts" };

/** x.ts gives way to x.web.ts where there is one; next/* gives way to the shims. */
const webFiles = () => ({
  name: "web-files",
  enforce: "pre",
  async resolveId(id, from, opts) {
    if (shims[id]) return normalizePath(path.join(site, "shims", shims[id])); // one spelling of the path, or the module is loaded twice
    if ((!/^[.@]/.test(id) && !normalizePath(id).startsWith(normalizePath(src))) || id.includes(".web") || id.includes("?")) return null;
    const got = await this.resolve(id, from, { ...opts, skipSelf: true });
    if (!got || !normalizePath(got.id).startsWith(normalizePath(src))) return null;
    const web = got.id.replace(/\.(tsx?)$/, ".web.$1");
    return web !== got.id && existsSync(web) ? web : got;
  },
});

/** For the page: every "use client" module, loaded when a tree mentions it. */
const clientList = () => ({
  name: "client-list",
  resolveId: (id) => (id === "virtual:client-components" ? "\0clients" : null),
  load(id) {
    if (id !== "\0clients") return null;
    const files = [...walk(path.join(src, "app")), ...walk(path.join(src, "components")), path.join(site, "shims/link.tsx")].filter((f) => f.endsWith(".tsx") && isClient(readFileSync(f, "utf8")));
    return `export default {${files.map((f) => `${JSON.stringify(idOf(f))}: () => import(${JSON.stringify(normalizePath(f))})`).join(",\n")}}`;
  },
});

/** For the worker: a "use client" module is only a set of names. */
const clientRefs = () => ({
  name: "client-refs",
  enforce: "post",
  transform(code, id) {
    const file = id.split("?")[0];
    if (!file.endsWith(".tsx") || !existsSync(file) || !isClient(readFileSync(file, "utf8"))) return null;
    const names = this.parse(code).body.flatMap((n) =>
      n.type === "ExportDefaultDeclaration" ? ["default"]
      : n.type !== "ExportNamedDeclaration" ? []
      : n.declaration ? (n.declaration.declarations?.map((d) => d.id.name) ?? [n.declaration.id.name])
      : n.specifiers.map((s) => s.exported.name));
    const ref = (n) => `Object.assign(() => { throw new Error("client component") }, { $client: ${JSON.stringify(`${idOf(file)}#${n}`)} })`;
    return { code: names.map((n) => (n === "default" ? `export default ${ref(n)};` : `export const ${n} = ${ref(n)};`)).join("\n"), map: null };
  },
});

/** The files behind checked maths, at an address that changes with them. */
const mathsFiles = ({ dir, version }, out) => ({
  name: "maths-files",
  closeBundle() {
    cpSync(dir, path.join(out, "maths", version), { recursive: true });
    // The app's own copy of Python, when it was built on this computer. The website has the one above.
    rmSync(path.join(out, "python"), { recursive: true, force: true });
  },
  configureServer(server) {
    server.middlewares.use(`/maths/${version}`, (q, r, next) => {
      const file = path.join(dir, path.basename(q.url.split("?")[0]));
      if (!existsSync(file)) return next();
      r.setHeader("content-type", file.endsWith(".mjs") ? "text/javascript" : file.endsWith(".wasm") ? "application/wasm" : "application/octet-stream");
      r.end(readFileSync(file));
    });
  },
});

/** The rules for the page, and a copy of it under the name simple hosts serve for any address they do not know. */
const hosting = (mode, out, python) => ({
  name: "hosting",
  apply: "build",
  transformIndexHtml: () => [{ tag: "meta", injectTo: "head-prepend", attrs: { "http-equiv": "Content-Security-Policy", content: csp(mode === "test" ? ["http://localhost:3212"] : []) } }],
  closeBundle() {
    copyFileSync(path.join(out, "index.html"), path.join(out, "404.html"));
    if (mode !== "test") writeFileSync(path.join(out, "licenses.txt"), `${licenses()}\n${readFileSync(path.join(python.dir, "licenses.txt"), "utf8")}`);
  },
});

/** "use client" marks are ours to read, and the pages do share components. */
const onLog = (level, log, next) => (["MODULE_LEVEL_DIRECTIVE", "INEFFECTIVE_DYNAMIC_IMPORT"].includes(log.code) ? undefined : next(level, log));

const outFor = (mode) => path.join(root, mode === "test" ? "dist/test" : "dist/site");

export default defineConfig(async ({ mode }) => {
  const python = await maths();
  return {
    root: site,
    base: `/${process.env.OPENCHALK_BASE ?? ""}/`.replace(/\/+/g, "/"),
    publicDir: path.join(root, "public"),
    resolve: { alias: { "@": src } },
    define: { "process.env": "{}", __BUILD__: Date.now(), __MATHS__: JSON.stringify(python.version) },
    plugins: [webFiles(), clientList(), hosting(mode, outFor(mode), python), mathsFiles(python, outFor(mode))],
    worker: { format: "es", plugins: () => [webFiles(), clientRefs()] },
    server: { port: 3300, fs: { allow: [path.join(root, "../..")] } },
    // "vite build --mode test" adds the hooks the browser tests use to look inside.
    build: { outDir: outFor(mode), emptyOutDir: true, target: "es2023", modulePreload: { polyfill: false }, chunkSizeWarningLimit: 3000, rolldownOptions: { onLog } },
  };
});
