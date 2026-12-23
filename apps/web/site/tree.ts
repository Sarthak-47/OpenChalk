import { Fragment, isValidElement, type ReactElement, type ReactNode } from "react";

/**
 * Pages run in the worker, next to the database, exactly as they run on the
 * Node server. What they return is flattened here into plain data that
 * postMessage can carry: HTML tags, text, and references to client components
 * with their props. draw.ts turns it back into React elements on the page.
 */
export type Flat = { $el: "host" | "client" | "fragment"; type: string; key: string | null; props: Record<string, unknown> };

export async function flatten(v: unknown): Promise<unknown> {
  if (v instanceof Promise) return flatten(await v);
  if (typeof v === "function") throw new Error("A page cannot pass a function to a client component.");
  if (v === null || typeof v !== "object") return v;
  if (isValidElement(v)) return element(v);
  if (Array.isArray(v)) return Promise.all(v.map(flatten));
  if (Object.getPrototypeOf(v) === Object.prototype || Object.getPrototypeOf(v) === null) return props(v as Record<string, unknown>);
  return v; // dates, maps, bytes: postMessage copies them
}

const props = async (o: Record<string, unknown>) => Object.fromEntries(await Promise.all(Object.entries(o).map(async ([k, x]) => [k, await flatten(x)] as const)));

async function element(e: ReactElement): Promise<unknown> {
  const { type, key } = e;
  const p = e.props as Record<string, unknown>;
  if (typeof type === "string") return { $el: "host", type, key, props: await props(p) } satisfies Flat;
  if (type === Fragment) return { $el: "fragment", type: "", key, props: await props(p) } satisfies Flat;
  const ref = (type as unknown as { $client?: string }).$client;
  if (ref) return { $el: "client", type: ref, key, props: await props(p) } satisfies Flat;
  if (typeof type !== "function") throw new Error("Unknown kind of component in a page.");
  const out = await flatten(await (type as (p: unknown) => ReactNode)(p));
  return key === null ? out : ({ $el: "fragment", type: "", key, props: { children: out } } satisfies Flat);
}
