import { createElement, Fragment, type ReactNode } from "react";
import { preloadMaths } from "@/lib/math/engine.web";
import { flatten } from "./tree";

/** The app folder, read the way Next reads it: [id], [...path] and (group) folders. */
type Mod = Record<string, unknown>;
type Params = Record<string, string | string[]>;
const handlers = import.meta.glob<Mod>("@/app/api/**/route.ts");
const pages = import.meta.glob<Mod>("@/app/**/page.tsx");
const layouts = import.meta.glob<Mod>(["@/app/*/**/layout.tsx"]);
const missing = import.meta.glob<Mod>("@/app/not-found.tsx", { eager: true });

const dirOf = (file: string) => file.replace(/^.*?\/app(?=\/)/, "").replace(/\/[^/]+$/, "");
const table = (mods: Record<string, () => Promise<Mod>>) =>
  Object.entries(mods)
    .map(([file, load]) => {
      const dir = dirOf(file);
      const names: string[] = [];
      const re = dir
        .replace(/\/\([^)]+\)/g, "")
        .replace(/\[(\.{3})?(\w+)\]/g, (_, many, name) => (names.push((many ?? "") + name), many ? "(.+)" : "([^/]+)"));
      return { dir, load, names, re: new RegExp(`^${re || "/"}$`) };
    })
    .sort((a, b) => a.names.length - b.names.length);
const api = table(handlers);
const views = table(pages);
const frames = Object.entries(layouts).map(([file, load]) => ({ dir: dirOf(file), load }));

/** As Next gives it: a list when a name comes more than once. */
const asked = (q: URLSearchParams) => Object.fromEntries([...new Set(q.keys())].map((k) => [k, q.getAll(k).length > 1 ? q.getAll(k) : q.get(k)!]));

function find(list: ReturnType<typeof table>, path: string) {
  for (const r of list) {
    const m = r.re.exec(path);
    if (!m) continue;
    const params: Params = {};
    r.names.forEach((n, i) => (n.startsWith("...") ? (params[n.slice(3)] = m[i + 1].split("/").map(decodeURIComponent)) : (params[n] = decodeURIComponent(m[i + 1]))));
    return { ...r, params };
  }
  return null;
}

export async function handle(req: Request): Promise<Response> {
  const hit = find(api, new URL(req.url).pathname);
  if (!hit) return Response.json({ error: "Not found" }, { status: 404 });
  const fn = (await hit.load())[req.method] as ((r: Request, c: { params: Promise<Params> }) => Promise<Response>) | undefined;
  if (!fn) return Response.json({ error: "Method not allowed" }, { status: 405 });
  try {
    return await fn(req, { params: Promise.resolve(hit.params) });
  } catch (e) {
    console.error(e);
    return Response.json({ error: "Something went wrong." }, { status: 500 });
  }
}

type Title = string | { absolute?: string; default?: string; template?: string } | undefined;
export interface Rendered {
  tree: unknown;
  title: string;
}

/** Run a page and the layouts around it. */
export async function render(href: string): Promise<Rendered> {
  const url = new URL(href, self.location.origin);
  if (/^\/sets\/[^/]+\/(solve|live|quiz|chat\/[^/]+)$/.test(url.pathname)) preloadMaths();
  const hit = find(views, url.pathname);
  const notFound = (): Rendered => ({ tree: null, title: "Not found · OpenChalk" });
  const lost = async () => ({ ...notFound(), tree: await flatten(createElement(Object.values(missing)[0].default as () => ReactNode)) });
  if (!hit) return lost();
  const props = { params: Promise.resolve(hit.params), searchParams: Promise.resolve(asked(url.searchParams)) };
  const around = await Promise.all(frames.filter((f) => hit.dir === f.dir || hit.dir.startsWith(`${f.dir}/`)).sort((a, b) => a.dir.length - b.dir.length).map(async (f) => ({ dir: f.dir, mod: await f.load() })));
  const page = await hit.load();

  let title = "OpenChalk";
  let template = "%s · OpenChalk";
  try {
    for (const mod of [...around.map((a) => a.mod), page]) {
      const meta = ((await (mod.generateMetadata as ((p: unknown) => Promise<{ title?: Title }>) | undefined)?.(props)) ?? mod.metadata) as { title?: Title } | undefined;
      const t = meta?.title;
      if (typeof t === "string") title = template.replace("%s", t);
      else if (t) {
        title = t.absolute ?? (t.default ? template.replace("%s", t.default) : title);
        template = t.template ?? template;
      }
    }
    let node: ReactNode = createElement(Fragment, { key: hit.dir + url.pathname + url.search }, createElement(page.default as (p: object) => ReactNode, props));
    for (const a of around.reverse()) {
      // Keyed by its folder and params, so moving between pages of a subject keeps the menu as it is.
      node = createElement(Fragment, { key: a.dir + JSON.stringify(hit.params) }, createElement(a.mod.default as (p: Record<string, unknown>) => ReactNode, { ...props, children: node }));
    }
    return { tree: await flatten(node), title };
  } catch (e) {
    if ((e as { digest?: string }).digest === "NOT_FOUND") return lost();
    throw e;
  }
}
