import { createElement, Fragment, type ComponentType, type ReactNode } from "react";
import modules from "virtual:client-components";
import type { Flat } from "./tree";

const ready = new Map<string, ComponentType>();

/** Load the code of every client component in the tree first, so nothing flickers. */
export async function load(v: unknown): Promise<void> {
  const need = new Set<string>();
  (function walk(x: unknown) {
    if (x === null || typeof x !== "object") return;
    if ((x as Flat).$el === "client") need.add((x as Flat).type);
    for (const y of Object.values(x)) walk(y);
  })(v);
  await Promise.all(
    [...need].filter((id) => !ready.has(id)).map(async (id) => {
      const [file, name] = id.split("#");
      ready.set(id, (await modules[file]())[name] as ComponentType);
    }),
  );
}

export function draw(v: unknown): unknown {
  if (v === null || typeof v !== "object") return v;
  if (Array.isArray(v)) return v.map(draw);
  const f = v as Flat;
  if (!f.$el) return Object.getPrototypeOf(v) === Object.prototype ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, draw(x)])) : v;
  const { children, ...rest } = Object.fromEntries(Object.entries(f.props).map(([k, x]) => [k, draw(x)]));
  const type = f.$el === "host" ? f.type : f.$el === "fragment" ? Fragment : ready.get(f.type)!;
  return createElement(type as string, { ...rest, key: f.key ?? undefined }, ...(Array.isArray(children) ? (children as ReactNode[]) : [children as ReactNode]));
}
