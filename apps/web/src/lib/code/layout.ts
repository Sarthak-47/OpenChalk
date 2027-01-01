import { edgesOf, isPlain, stateAt, words, type Call, type Obj, type Trace, type Val } from "./trace";

/** Where nodes, trees and calls stand on the board. Pure geometry, in board units. */

export interface Dot {
  id: number;
  x: number;
  y: number;
  text: string;
  /** Goes nowhere further. */
  ends?: boolean;
}
export interface Link {
  from: number;
  to: number;
}

const field = (o: Obj | undefined, name: string): Val | undefined => (o?.k === "obj" ? o.i.find(([n]) => n === name)?.[1] : undefined);
const label = (o: Obj) => {
  const v = o.k === "obj" ? o.i.find(([n]) => !["next", "left", "right", "prev", "parent"].includes(n))?.[1] : undefined;
  return v && isPlain(v) ? v[1].replace(/^(['"])(.*)\1$/, "$2").slice(0, 5) : "";
};
const isNode = (o: Obj | undefined, by: string) => o?.k === "obj" && o.i.some(([n]) => n === by) && (by !== "next" || !o.i.some(([n]) => n === "left"));

/* ---------- linked lists ---------- */

const places = new WeakMap<Trace, Map<number, [row: number, col: number]>>();
/**
 * A node keeps the place it had when it first came up, so that what moves is the arrows.
 * Lists that were there from the start get a row each. Nodes made one by one share a row.
 */
function chainPlaces(t: Trace): Map<number, [number, number]> {
  let at = places.get(t);
  if (at) return at;
  places.set(t, (at = new Map()));
  let rows = 0;
  let loose: [number, number] | null = null;
  const pool = new Set<string>();
  for (let i = 0; i < t.steps.length; i++) {
    const key = JSON.stringify(t.steps[i].h);
    if (pool.has(key)) continue;
    pool.add(key);
    const { heap } = stateAt(t, i);
    const fresh = [...heap].filter(([id, o]) => !at.has(id) && isNode(o, "next")).map(([id]) => id);
    if (!fresh.length) continue;
    const pointed = new Set(fresh.map((id) => field(heap.get(id), "next")));
    const heads = fresh.filter((id) => !pointed.has(id));
    for (const head of heads.length ? heads : [Math.min(...fresh)]) {
      const chain: number[] = [];
      for (let n: Val | undefined = head; typeof n === "number" && !at.has(n) && !chain.includes(n) && heap.has(n); n = field(heap.get(n), "next")) chain.push(n);
      if (chain.length === 1) {
        loose ??= [rows++, 0];
        at.set(chain[0], [loose[0], loose[1]++]);
      } else {
        chain.forEach((n, c) => at.set(n, [rows, c]));
        rows++;
      }
    }
  }
  return at;
}

export const LINK = { w: 74, h: 84, box: 46, tall: 34 };
export function chains(t: Trace, step: number): { dots: Dot[]; links: Link[] } {
  const { heap } = stateAt(t, step);
  const at = chainPlaces(t);
  const dots: Dot[] = [], links: Link[] = [];
  for (const [id, o] of heap) {
    const p = at.get(id);
    if (!p || !isNode(o, "next")) continue;
    const next = field(o, "next");
    dots.push({ id, x: p[1] * LINK.w + LINK.box / 2, y: p[0] * LINK.h + LINK.h / 2, text: label(o), ends: typeof next !== "number" });
    if (typeof next === "number" && at.has(next) && heap.has(next)) links.push({ from: id, to: next });
  }
  return { dots, links };
}

/* ---------- trees ---------- */

export const TREE = { w: 40, h: 58, r: 17 };
export function trees(t: Trace, step: number): { dots: Dot[]; links: Link[]; w: number; h: number } {
  const { heap } = stateAt(t, step);
  const nodes = [...heap].filter(([, o]) => isNode(o, "left"));
  const below = new Set(nodes.flatMap(([, o]) => [field(o, "left"), field(o, "right")]).filter((v) => typeof v === "number"));
  const dots: Dot[] = [], links: Link[] = [];
  const seen = new Set<number>();
  let x = 0, deep = 0;
  const visit = (id: number, depth: number) => {
    const o = heap.get(id);
    if (!o || seen.has(id)) return;
    seen.add(id);
    deep = Math.max(deep, depth);
    const [l, r] = [field(o, "left"), field(o, "right")];
    if (typeof l === "number") {
      if (!seen.has(l)) links.push({ from: id, to: l });
      visit(l, depth + 1);
    }
    dots.push({ id, x: x++ * TREE.w + TREE.w / 2, y: depth * TREE.h + TREE.h / 2, text: label(o) });
    if (typeof r === "number") {
      if (!seen.has(r)) links.push({ from: id, to: r });
      visit(r, depth + 1);
    }
  };
  for (const [id] of nodes) if (!below.has(id)) {
    visit(id, 0);
    x += 0.6;
  }
  return { dots, links, w: Math.max(1, x) * TREE.w, h: (deep + 1) * TREE.h };
}

/** A list read as a heap: the children of i are at 2i + 1 and 2i + 2. */
export function heapTree(items: string[]): { dots: Dot[]; links: Link[]; w: number; h: number } {
  const depth = Math.floor(Math.log2(Math.max(1, items.length))) + 1;
  const wide = Math.max(44, ...items.map((s) => s.length * 9 + 18));
  const w = 2 ** (depth - 1) * wide;
  const dots = items.map((text, i) => {
    const d = Math.floor(Math.log2(i + 1)), n = i + 1 - 2 ** d;
    return { id: i, text, x: ((n + 0.5) * w) / 2 ** d, y: d * TREE.h + TREE.h / 2 };
  });
  return { dots, links: dots.slice(1).map((d) => ({ from: (d.id - 1) >> 1, to: d.id })), w, h: depth * TREE.h };
}

/* ---------- graphs ---------- */

export interface Graph {
  dots: { name: string; text: string; x: number; y: number }[];
  edges: { from: number; to: number; weight?: string; both: boolean }[];
  w: number;
  h: number;
}
/** Around an oval: no edge then runs through a node it does not touch. */
export function graph(o: Obj, heap: Map<number, Obj>): Graph {
  if (o.k !== "dict") return { dots: [], edges: [], w: 0, h: 0 };
  const names = o.i.map(([k]) => (k as [string, string])[1]);
  const text = names.map((n) => n.replace(/^(['"])(.*)\1$/, "$2"));
  const r = Math.max(70, names.length * 15);
  const side = Math.max(30, Math.max(...text.map((s) => s.length)) * 5);
  const w = r * 2.5 + side * 2, h = r * 1.7 + 74;
  const dots = names.map((name, i) => {
    const a = (i / names.length) * 2 * Math.PI - Math.PI / 2 - (names.length % 2 ? 0 : Math.PI / names.length);
    return { name, text: text[i], x: w / 2 + Math.cos(a) * r * 1.25, y: h / 2 + 9 + Math.sin(a) * r * 0.85 };
  });
  const at = new Map(names.map((n, i) => [n, i]));
  const edges: Graph["edges"] = [];
  for (const e of edgesOf(o, heap)) {
    const from = at.get(e.from), to = at.get(e.to);
    if (from === undefined || to === undefined) continue;
    const back = edges.find((x) => x.from === to && x.to === from && x.weight === e.weight);
    if (back) back.both = true;
    else edges.push({ from, to, weight: e.weight, both: false });
  }
  return { dots, edges, w, h };
}

/* ---------- calls ---------- */

export const MOST_CALLS = 90;
export interface CallDot {
  n: number;
  x: number;
  y: number;
  text: string;
  w: number;
  call: Call;
}
/** The tree of calls, when a function calls itself. Places are for the whole run, so nothing jumps as it grows. */
export function callTree(t: Trace): { dots: CallDot[]; w: number; h: number } | null {
  const all = t.calls;
  if (all.length < 3 || t.callCount > all.length) return null;
  // Functions that come up again below themselves, and the calls that lead to them. Helpers are left out.
  const again = new Set<string>();
  for (const c of all) for (let p = c.p; p; p = all[p - 1].p) if (all[p - 1].n === c.n) {
    again.add(c.n);
    break;
  }
  const keep = all.map((c) => again.has(c.n));
  for (let i = all.length - 1; i >= 0; i--) if (keep[i] && all[i].p) keep[all[i].p - 1] = true;
  const kept = all.flatMap((c, i) => (keep[i] ? [i] : []));
  if (kept.length < 3 || kept.length > MOST_CALLS) return null;
  const at = new Map(kept.map((i, n) => [i + 1, n + 1]));
  // Whatever calls a call that is kept is kept too.
  const calls: Call[] = kept.map((i) => ({ ...all[i], p: at.get(all[i].p) ?? 0 }));
  // Values that are the same in every call say nothing, and long lists say little where there is a number to go by.
  const say = new Map([...new Set(calls.map((c) => c.n))].map((n) => {
    const own = calls.filter((c) => c.n === n);
    const varies = own[0].a.map(([, v], i) => own.length === 1 || own.some((c) => c.a[i]?.[1] !== v));
    const list = own[0].a.map((_, i) => own.every((c) => /^[[{]/.test(c.a[i]?.[1] ?? "")));
    return [n, varies.some((v, i) => v && !list[i]) ? varies.map((v, i) => v && !list[i]) : varies];
  }));
  const text = calls.map((c) => {
    const args = c.a.filter((_, i) => say.get(c.n)![i]).map(([, v]) => (v.length > 16 ? `${v.slice(0, 15)}…` : v));
    const named = !args.length || !c.p || calls[c.p - 1].n !== c.n;
    return `${named ? c.n : ""}${named && args.length ? " " : ""}${args.join(", ")}`;
  });
  const wide = text.map((s, i) => Math.max(s.length, (calls[i].r ?? "").length > 12 ? 0 : (calls[i].r ?? "").length) * 8.4 + 20);
  const kids: number[][] = calls.map(() => []);
  const roots: number[] = [];
  calls.forEach((c, i) => (c.p ? kids[c.p - 1].push(i) : roots.push(i)));
  const x: number[] = [], y: number[] = [];
  let edge = 0, low = 0;
  const place = (i: number, depth: number) => {
    low = Math.max(low, depth);
    y[i] = depth * 62 + 22;
    const from = edge;
    for (const k of kids[i]) place(k, depth + 1);
    if (!kids[i].length) {
      x[i] = edge + wide[i] / 2;
      edge += wide[i] + 8;
    } else {
      x[i] = (x[kids[i][0]] + x[kids[i].at(-1)!]) / 2;
      // A wide call over narrow ones needs its own room.
      const short = Math.max(from + wide[i] / 2 - x[i], 0);
      if (short) shift(i, short);
      edge = Math.max(edge + short, x[i] + wide[i] / 2 + 8);
    }
  };
  const shift = (i: number, by: number) => {
    x[i] += by;
    for (const k of kids[i]) shift(k, by);
  };
  for (const r of roots) place(r, 0);
  return { dots: calls.map((call, i) => ({ n: i + 1, x: x[i], y: y[i], text: text[i], w: wide[i], call })), w: edge, h: low * 62 + 62 };
}

export const cellText = (v: Val, heap: Map<number, Obj>) => words(v, heap, 22);
