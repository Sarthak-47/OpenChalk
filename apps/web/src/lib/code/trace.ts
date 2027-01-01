/** A run as tracer.py records it, and what the board needs from it: one view for each line that ran. */

/** A plain value as [kind, text], or the number of an object. */
export type Val = number | [kind: string, text: string];
export interface Frame {
  n: string;
  id: number;
  d: number;
  v: [string, Val][];
}
export type Obj =
  /** `s` is the shape of a numpy array. */
  | { k: "list" | "set"; n: string; i: Val[]; m?: number; f?: string[]; s?: string }
  | { k: "dict"; n: string; i: [Val, Val][]; m?: number }
  | { k: "obj"; n: string; i: [string, Val][] }
  | { k: "other"; n: string; i: string };
export interface Worked {
  k: "if" | "set" | "add" | "give";
  /** As it is written, with the numbers put in, and what comes out. */
  q: string;
  w?: string;
  r: string;
  /** The result is an array, and `r` only its shape. */
  s?: 1;
  to?: string;
}
export interface Step {
  e: "line" | "return" | "error" | "end";
  l: number;
  f: number[];
  h: Record<string, number>;
  o: number;
  r?: Val;
  x?: string;
  c?: Worked;
  deep?: number;
}
export interface Call {
  n: string;
  a: [string, string][];
  p: number;
  s: number;
  t?: number;
  r?: string;
}
export interface Problem {
  line: number | null;
  text: string;
  help: string;
}
export interface Trace {
  ok: boolean;
  error?: Problem;
  cut?: "steps" | "output";
  /** For each function, by its first line: which variables are places in which list, one set for each direction. */
  at?: Record<string, Record<string, [string[], string[]]>>;
  out: string;
  steps: Step[];
  pool: string[];
  calls: Call[];
  callCount: number;
  result?: string;
}

export interface State {
  frames: Frame[];
  heap: Map<number, Obj>;
}
/** One moment to show: the line that ran, and how things stand after it. */
export interface View {
  line: number | null;
  /** Steps whose state is shown, and the one before it. */
  at: number;
  was: number;
  worked?: Worked;
  error?: string;
  /** The function that ends here, and what it gives. */
  gives?: { name: string; value: Val };
  out: number;
  end?: boolean;
}

export function viewsOf(t: Trace): View[] {
  const { steps } = t;
  if (!steps.length) return [];
  const top = (s: Step) => s.f.at(-1);
  const frameId = (s: Step) => (top(s) === undefined ? 0 : (JSON.parse(t.pool[top(s)!]) as Frame).id);
  const views: View[] = [{ line: null, at: 0, was: 0, out: 0 }];
  for (let i = 0; i < steps.length; i++) {
    const s = steps[i], after = steps[i + 1];
    if (s.e === "line") {
      // "return x" and the return itself are one moment, and so are a line and the error it raises.
      if (after && (after.e === "return" || after.e === "error") && after.l === s.l && frameId(after) === frameId(s)) continue;
      const to = after ? i + 1 : i;
      views.push({ line: s.l, at: to, was: i, worked: s.c, out: steps[to].o });
    } else {
      const before = steps[i - 1];
      const same = before?.e === "line" && before.l === s.l && frameId(before) === frameId(s);
      const was = same ? i - 1 : i;
      const worked = same ? before.c : undefined;
      if (s.e === "error") views.push({ line: s.l, at: i, was, error: s.x, worked, out: s.o });
      else if (s.e === "return") views.push({ line: s.l, at: i, was, worked, out: s.o, gives: { name: (JSON.parse(t.pool[top(s)!]) as Frame).n, value: s.r ?? ["none", "None"] } });
    }
  }
  return views;
}

const seen = new WeakMap<Trace, Map<number, State>>();
export function stateAt(t: Trace, step: number): State {
  let m = seen.get(t);
  if (!m) seen.set(t, (m = new Map()));
  let s = m.get(step);
  if (!s) {
    const { f, h } = t.steps[step];
    s = { frames: f.map((n) => JSON.parse(t.pool[n])), heap: new Map(Object.entries(h).map(([id, n]) => [Number(id), JSON.parse(t.pool[n])])) };
    m.set(step, s);
  }
  return s;
}

/* ---------- values in words ---------- */

export const isPlain = (v: Val): v is [string, string] => typeof v !== "number";
export const sameVal = (a?: Val, b?: Val) => a === b || (Array.isArray(a) && Array.isArray(b) && a[1] === b[1] && a[0] === b[0]);

/** Short enough to sit in a cell. */
export function words(v: Val, heap: Map<number, Obj>, most = 36, depth = 0): string {
  if (isPlain(v)) return cut(v[1], most);
  const o = heap.get(v);
  if (!o) return "…";
  if (depth > 3) return "…";
  const inner = (x: Val) => words(x, heap, most, depth + 1);
  if (o.k === "other") return o.i;
  if (o.k === "obj") {
    const val = o.i.find(([n]) => n === "val" || n === "value" || n === "data" || n === "key");
    return val && isPlain(val[1]) ? `${o.n}(${val[1][1]})` : o.n;
  }
  if (o.k === "dict") return cut(`{${o.i.map(([a, b]) => `${inner(a)}: ${inner(b)}`).join(", ")}${o.m ? ", …" : ""}}`, most);
  const [a, b] = o.k === "set" ? ["{", "}"] : o.n === "tuple" ? ["(", ")"] : ["[", "]"];
  return cut(`${a}${o.i.map(inner).join(", ")}${o.m ? ", …" : ""}${b}`, most);
}
const cut = (s: string, most: number) => (s.length > most ? `${s.slice(0, most - 1)}…` : s);

/** Everything a line changed in the function at the top, said in words: `lo: 0 → 3`. At most a handful. */
export function changes(t: Trace, v: View): string[] {
  const a = stateAt(t, v.was), b = stateAt(t, v.at);
  const now = b.frames.at(-1), then = now && a.frames.find((f) => f.id === now.id);
  const out: string[] = [];
  if (!now) return out;
  if (!then) return [`${now.n || "The program"} starts${now.v.length ? ` with ${now.v.map(([n, x]) => `${n} = ${words(x, b.heap)}`).join(", ")}` : ""}`];
  const old = new Map(then.v);
  const told = new Set<number>();
  for (const [n, x] of now.v) {
    if (n !== "_" && !sameVal(old.get(n), x)) {
      out.push(old.has(n) && isPlain(x) && isPlain(old.get(n)!) ? `${n}: ${words(old.get(n)!, a.heap)} → ${words(x, b.heap)}` : `${n} = ${words(x, b.heap)}`);
      if (typeof x === "number") told.add(x);
    }
  }
  for (const [n, x] of now.v) if (typeof x === "number" && !told.has(x)) inside(n, x, a.heap, b.heap, told, out);
  return out.slice(0, 4);
}

function inside(name: string, id: number, a: Map<number, Obj>, b: Map<number, Obj>, told: Set<number>, out: string[]) {
  if (told.has(id) || out.length > 6) return;
  told.add(id);
  const x = a.get(id), y = b.get(id);
  if (!x || !y || x.k !== y.k) return;
  const w = (v: Val, h = b) => words(v, h, 24);
  if (x.k === "list" && y.k === "list") {
    const [p, q] = [x.i, y.i];
    if (q.length === p.length + 1 && p.every((v, i) => sameVal(v, q[i]))) out.push(`${name} gets ${w(q.at(-1)!)} at the end`);
    else if (q.length === p.length - 1 && q.every((v, i) => sameVal(v, p[i]))) out.push(`${w(p.at(-1)!, a)} comes off the end of ${name}`);
    else if (q.length === p.length - 1 && q.every((v, i) => sameVal(v, p[i + 1]))) out.push(`${w(p[0], a)} comes off the front of ${name}`);
    else if (q.length === p.length) {
      const at = q.flatMap((v, i) => (sameVal(v, p[i]) ? [] : [i]));
      if (at.length === 2 && sameVal(p[at[0]], q[at[1]]) && sameVal(p[at[1]], q[at[0]])) out.push(`${name}[${at[0]}] and ${name}[${at[1]}] trade places`);
      else for (const i of at.slice(0, 3)) out.push(`${name}[${i}]: ${w(p[i], a)} → ${w(q[i])}`);
    } else out.push(`${name} = ${words(id, b)}`);
  } else if (x.k === "set" && y.k === "set") {
    const has = (l: Val[], v: Val) => l.some((z) => sameVal(z, v));
    for (const v of y.i) if (!has(x.i, v)) out.push(`${name} gets ${w(v)}`);
    for (const v of x.i) if (!has(y.i, v)) out.push(`${w(v, a)} leaves ${name}`);
  } else if (x.k === "dict" && y.k === "dict") {
    for (const [k, v] of y.i) {
      const was = x.i.find(([z]) => sameVal(z, k));
      if (!was) out.push(`${name}[${w(k)}] = ${w(v)}`);
      else if (!sameVal(was[1], v)) out.push(`${name}[${w(k)}]: ${w(was[1], a)} → ${w(v)}`);
    }
  } else if (x.k === "obj" && y.k === "obj") {
    for (const [n, v] of y.i) {
      const was = x.i.find(([z]) => z === n)?.[1];
      if (!sameVal(was, v)) out.push(`${name === "self" ? name : words(id, b)}.${n} = ${w(v)}`);
    }
  }
  // Things inside it may have changed while it stayed the same.
  const parts = y.k === "dict" ? y.i.map(([k, v]) => [`${name}[${w(k)}]`, v] as const) : y.k === "obj" ? y.i.map(([n, v]) => [`${name}.${n}`, v] as const) : y.k === "other" ? [] : y.i.map((v, i) => [`${name}[${i}]`, v] as const);
  for (const [n, v] of parts) if (typeof v === "number") inside(n, v, a, b, told, out);
}

const moved = new WeakMap<Trace, Map<number, Set<string>>>();
/** The variables whose value changes while that call runs, over the whole recording. */
export function moving(t: Trace, frame: number): Set<string> {
  let m = moved.get(t);
  if (!m) {
    moved.set(t, (m = new Map()));
    const held = new Map<number, Map<string, Val>>();
    for (const n of new Set(t.steps.flatMap((s) => s.f.slice(-1)))) {
      const f = JSON.parse(t.pool[n]) as Frame;
      const was = held.get(f.id) ?? new Map<string, Val>();
      const names = m.get(f.id) ?? new Set<string>();
      for (const [k, v] of f.v) {
        if (was.has(k) && !sameVal(was.get(k), v)) names.add(k);
        was.set(k, v);
      }
      held.set(f.id, was);
      m.set(f.id, names);
    }
  }
  return m.get(frame) ?? new Set();
}

/** A sum as one line of text. "j -= 1" says itself what it changes. */
export const target = (w: Worked) => (w.to && w.k !== "add" ? w.to : "");

/** What the chalk says under the board. The first is the line with its numbers in, the rest what it changed. */
export function caption(t: Trace, v: View, code: string): { sum?: Worked; says: string[] } {
  const src = v.line === null ? "" : (code.split("\n")[v.line - 1] ?? "").trim();
  if (v.line === null) {
    const c = t.calls[0];
    return { says: [c && c.s === 0 ? `${c.n} is called${c.a.length ? ` with ${c.a.map(([n, x]) => `${n} = ${x}`).join(", ")}` : ""}.` : "Nothing has run yet."] };
  }
  const says = v.error ? [] : changes(t, v);
  const sum = v.worked;
  // The sum already says what the one variable became.
  if (sum && !sum.s && (sum.k === "set" || sum.k === "add") && says.length === 1 && sum.to && says[0].startsWith(sum.to)) says.length = 0;
  const next = t.steps[v.at];
  const indent = (l: number) => /^\s*/.exec(code.split("\n")[l - 1] ?? "")![0].length;
  const goesIn = !!next && next.l !== v.line && indent(next.l) > indent(v.line);
  if (v.error) says.push(v.error);
  else if (v.gives) {
    const val = words(v.gives.value, stateAt(t, v.at).heap, 60);
    says.push(val === "None" ? `${v.gives.name} is done.` : `${v.gives.name} gives back ${val}.`);
  } else if (/^(async )?for\b/.test(src) && !says.length) {
    says.push(goesIn ? (/^(async )?for _ in\b/.test(src) ? "On to the next round." : "On to the next one, which has the same value.") : "Nothing is left, so the loop ends.");
  } else if (!says.length && !sum) says.push(/^def\b|^class\b/.test(src) ? "Python now knows this name." : /^(break|continue|pass)\b/.test(src) ? { break: "Out of the loop.", continue: "Straight to the next round.", pass: "Nothing to do here." }[src.split(/\W/)[0]]! : "");
  const printed = t.out.slice(t.steps[v.was].o, v.out);
  if (printed.trim()) says.push(`Prints ${cut(printed.trim(), 60)}`);
  if (!sum && !says.some(Boolean)) says.push(/^(if|elif|while)\b/.test(src) ? (goesIn ? "This holds, so the lines under it run." : "This does not hold, so the lines under it are left out.") : /^[^=(]+[^=!<>]=[^=]/.test(src) ? "It gets the value it already had." : "Nothing changes here.");
  return { sum, says: says.filter(Boolean) };
}

/** The run told in lines, for the tutor: how it began and how it ended. */
export function story(t: Trace, views: View[], code: string, first = 4, last = 12): string {
  const line = (v: View) => {
    const c = caption(t, v, code);
    return `${v.line ? `line ${v.line}` : "start"}: ${[c.sum && `${target(c.sum) ? `${target(c.sum)} = ` : ""}${c.sum.q}${c.sum.w ? ` is ${c.sum.w}` : ""}, which gives ${c.sum.r}`, ...c.says].filter(Boolean).join("; ")}`;
  };
  if (views.length <= first + last) return views.map(line).join("\n");
  return [...(first ? views.slice(0, first).map(line) : []), ...(first ? [`… ${views.length - first - last} more lines ran …`] : []), ...views.slice(-last).map(line)].join("\n");
}

/* ---------- what kind of picture ---------- */

/** Nodes that hang together through next, or left and right. */
export type Shape = "chain" | "tree" | "graph" | "grid" | "list" | "set" | "dict" | "obj" | "other";

export function shapeOf(id: number, heap: Map<number, Obj>): Shape {
  const o = heap.get(id);
  if (!o) return "other";
  if (o.k === "obj") {
    const f = new Set(o.i.map(([n]) => n));
    return f.has("left") && f.has("right") ? "tree" : f.has("next") ? "chain" : "obj";
  }
  if (o.k === "dict") return isGraph(o, heap) ? "graph" : "dict";
  if (o.k === "list" && o.i.length > 0 && o.i.every((v) => typeof v === "number")) {
    const rows = o.i.map((v) => heap.get(v as number));
    if (rows.every((r) => r?.k === "list" && r.n !== "tuple" && r.i.every((c) => isPlain(c))) && new Set(rows.map((r) => (r as { i: Val[] }).i.length)).size === 1 && ((rows[0] as { i: Val[] }).i.length > 1 || o.s)) return "grid";
  }
  return o.k;
}

/** Neighbours of a node in {"A": ["B"]} or {"A": [["B", 4]]}. */
export function edgesOf(o: Obj, heap: Map<number, Obj>): { from: string; to: string; weight?: string }[] {
  if (o.k !== "dict") return [];
  return o.i.flatMap(([k, v]) => {
    const row = typeof v === "number" ? heap.get(v) : undefined;
    if (!isPlain(k) || (row?.k !== "list" && row?.k !== "set")) return [];
    return row.i.flatMap((x) => {
      if (isPlain(x)) return [{ from: k[1], to: x[1] }];
      const pair = heap.get(x);
      return pair?.k === "list" && pair.i.length === 2 && pair.i.every(isPlain) ? [{ from: k[1], to: (pair.i[0] as [string, string])[1], weight: (pair.i[1] as [string, string])[1] }] : [];
    });
  });
}

function isGraph(o: Obj, heap: Map<number, Obj>): boolean {
  if (o.k !== "dict" || o.m || o.i.length < 2 || o.i.length > 14) return false;
  if (!o.i.every(([k, v]) => isPlain(k) && typeof v === "number" && ["list", "set"].includes(heap.get(v)?.k ?? ""))) return false;
  const nodes = new Set(o.i.map(([k]) => (k as [string, string])[1]));
  const edges = edgesOf(o, heap);
  const cells = o.i.reduce((n, [, v]) => n + (heap.get(v as number) as { i: Val[] }).i.length, 0);
  return edges.length > 0 && edges.length === cells && edges.every((e) => nodes.has(e.to));
}

/** The letters of a short text, so a pointer can stand under one. */
export function letters(v: Val): string[] | null {
  if (!isPlain(v) || v[0] !== "str" || v[1].includes("\\") || v[1].endsWith("…")) return null;
  const s = [...v[1].slice(1, -1)];
  return s.length > 0 && s.length <= 40 ? s : null;
}

/** Variables of this function that are places in a list of that length. */
export function pointers(frame: Frame, names: string[], length: number): { name: string; at: number }[] {
  const held = new Map(frame.v);
  return names.flatMap((name) => {
    // "i-1": the code reads the place before i.
    const [, base, by] = /^(.+?)([+-]\d+)?$/.exec(name)!;
    const v = held.get(base);
    if (!v || !isPlain(v) || v[0] !== "int") return [];
    const at = Number(v[1]) + Number(by ?? 0);
    // One step past either end is where a search stops, and worth seeing.
    return at >= -1 && at <= length ? [{ name, at }] : [];
  });
}
