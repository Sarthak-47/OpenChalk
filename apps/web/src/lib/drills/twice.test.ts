import { expect, it } from "vitest";
import { TEXTBOOK } from "../math/algorithms";
import { question } from "./check";
import { drillById } from "./index";
import { readFormula } from "./logic";
import type { Level, Made } from "./types";

/**
 * Every answer a second time: worked out here from the words of the question
 * alone, in another way than the drill does it.
 */

const RUNS = 40;
function again(id: string, solve: (q: string, m: Made, level: Level) => Record<string, unknown> | null) {
  it(`${id}: the same answer a second way`, () => {
    const bad: string[] = [];
    let seen = 0;
    for (const level of [1, 2, 3] as Level[]) for (let i = 1; i <= RUNS; i++) {
      const m = question(drillById(id)!, level, i), out = solve(m.question, m, level);
      if (!out) continue;
      for (const [label, want] of Object.entries(out)) for (const a of m.asks.filter((x) => x.label.startsWith(label))) {
        seen++;
        const same = typeof want === "number" && a.kind === "number" ? Math.abs(a.answer - want) < 1e-6 * Math.max(1, Math.abs(want)) : String(a.answer) === String(want);
        if (!same) bad.push(`${level}/${i} ${a.label}: ${a.answer}, and here ${want}`);
      }
    }
    expect(bad.slice(0, 8)).toEqual([]);
    expect(seen).toBeGreaterThanOrEqual(RUNS);
  });
}
const nums = (s: string) => (s.replace(/[−–]/g, "-").replace(/(\d),(?=\d{3}(?!\d))/g, "$1").match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number);
const rows = (q: string) => q.split("\n").filter((l) => l.startsWith("|")).slice(2).map((l) => l.slice(1, -1).split("|").map((c) => c.trim().replace(/\*/g, "")));
const bold = (q: string) => [...q.matchAll(/\*\*(.+?)\*\*/g)].map((m) => m[1]);
const total = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
/** The first number after these words. */
const after = (q: string, words: RegExp) => nums(q.slice(q.search(words)))[0];
const range = (n: number) => Array.from({ length: n }, (_, i) => i);

again("cpu-scheduling", (q) => {
  const policy = /Round robin/.test(q) ? "RR" : /SRTF/.test(q) ? "SRTF" : /SJF/.test(q) ? "SJF" : /FCFS/.test(q) ? "FCFS" : "PRIORITY", quantum = policy === "RR" ? after(q, /quantum of/) : 0;
  const t = TEXTBOOK.scheduling.run({ policy, quantum, lowIsUrgent: true, processes: rows(q).map(([name, a, b, p]) => ({ name, arrival: +a, burst: +b, priority: +(p ?? 0) })) }, q)!;
  const table = t.steps[1].explain.split("\n").filter((l) => /^\| P\d/.test(l)).map(nums);
  return { "Average waiting": total(table.map((r) => r[6 - 1])) / table.length || total(table.map((r) => r.at(-1)!)) / table.length, "Average turnaround": total(table.map((r) => r.at(-2)!)) / table.length };
});
again("page-replacement", (q) => ({ "Page faults": nums(TEXTBOOK.paging.run({ policy: /FIFO/.test(q) ? "FIFO" : /LRU/.test(q) ? "LRU" : "OPT", frames: nums(bold(q)[1])[0], references: nums(bold(q)[0]) }, q)!.answer)[0] }));
again("disk-scheduling", (q) => {
  // The head moves one cylinder after the other.
  const head = +bold(q)[0], asked = nums(bold(q)[1]), policy = bold(q)[2];
  let dir = /larger/.test(q) ? 1 : -1, at = head, moved = 0;
  const left = new Set(asked), to = (x: number) => { while (at !== x) { at += Math.sign(x - at); moved++; } };
  if (policy === "FCFS") asked.forEach(to);
  else if (policy === "SSTF") while (left.size) { const x = [...left].sort((a, b) => Math.abs(a - at) - Math.abs(b - at))[0]; to(x); left.delete(x); }
  else for (left.delete(at); left.size; left.delete(at)) {
    const ahead = [...left].some((x) => (x - at) * dir > 0);
    if (ahead || (!policy.includes("LOOK") && at !== (dir > 0 ? 199 : 0))) { at += dir; moved++; }
    else if (!policy.startsWith("C-")) dir = -dir;
    else to(policy === "C-SCAN" ? (dir > 0 ? 0 : 199) : dir > 0 ? Math.min(...left) : Math.max(...left));
  }
  return { "Head movement": moved };
});
again("bankers-algorithm", (q) => {
  const r = rows(q).map((c) => ({ has: nums(c[1]), most: nums(c[2]) })), free = nums(bold(q)[0]);
  // Any order that works, by trying all of them.
  const ok = (left: number[], f: number[]): boolean => !left.length || left.some((i) => r[i].most.every((m, k) => m - r[i].has[k] <= f[k]) && ok(left.filter((x) => x !== i), f.map((x, k) => x + r[i].has[k])));
  return { "The state": ok(range(r.length), free) ? "safe" : "unsafe", "Processes that could": r.filter((p) => p.most.every((m, k) => m - p.has[k] <= free[k])).length };
});
again("effective-access-time", (q, _, level) => {
  const b = bold(q).map((s) => nums(s)[0]), [tlb, mem, hit] = b, walks = +(/has (\d) levels/.exec(q)?.[1] ?? 1), base = tlb + mem + (1 - hit / 100) * walks * mem;
  return level < 3 ? { Effective: base } : { Without: base, "With page": base + (b[4] * 1e6) / b[3] };
});
again("page-table-size", (q, _, level) => {
  const log = after(q, /logical/), page = nums(bold(q)[1])[0] * (/MB/.test(bold(q)[1]) ? 2 ** 20 : 1024), entry = nums(bold(q).at(-1)!)[0], offset = Math.log2(page);
  let levels = 0;
  for (let n = 2 ** log / page; n > 1; n = Math.ceil(n / (page / entry))) levels++;
  return { "Bits for the offset": offset, "Size of": ((2 ** log / page) * entry) / 1024, "Bits for the page": log - offset, ...(level > 1 ? { "Bits for the frame": after(q, /Physical/) - offset } : {}), "Levels needed": levels };
});
const bitsOf = (ip: string) => ip.split(".").map((p) => Number(p).toString(2).padStart(8, "0")).join("");
const ipOf = (bits: string) => bits.match(/.{8}/g)!.map((b) => parseInt(b, 2)).join(".");
again("subnetting", (q) => {
  const [ip, p] = bold(q)[0].split("/"), net = bitsOf(ip).slice(0, +p);
  return { "Subnet mask": ipOf("1".repeat(+p).padEnd(32, "0")), "Network address": ipOf(net.padEnd(32, "0")), Broadcast: ipOf(net.padEnd(32, "1")), Usable: 2 ** (32 - +p) - 2 };
});
again("vlsm", (q) => {
  const t = TEXTBOOK.vlsm.run({ network: bold(q)[0], hosts: rows(q).map(([name, h]) => ({ name, hosts: +h })) }, q)!;
  return Object.fromEntries([...t.answer.matchAll(/([A-E]) \(\d+ hosts\): \*\*(.+?)\*\*/g)].map((m) => [`Subnet of ${m[1]}`, m[2]]));
});
again("crc", (q) => {
  const powers = /\$(.+)\$/.exec(q)?.[1].split(" + ").map((t) => (t === "1" ? 0 : t === "x" ? 1 : +t.slice(2))), generator = powers ? range(powers[0] + 1).reverse().map((i) => (powers.includes(i) ? 1 : 0)).join("") : bold(q)[1];
  const t = TEXTBOOK.crc.run({ data: bold(q)[0], generator }, q)!;
  return { "Check bits": /CRC bits are \*\*(\d+)/.exec(t.answer)![1], "Bits that are sent": /frame is \*\*(\d+)/.exec(t.answer)![1] };
});
again("hamming-code", (q, m, level) => {
  const given = bold(q).find((s) => /^[01]+$/.test(s))!, flip = (s: string, i: number) => s.slice(0, i) + (s[i] === "1" ? "0" : "1") + s.slice(i + 1), syndrome = (s: string) => [...s].reduce((x, b, i) => (b === "1" ? x ^ (i + 1) : x), 0), data = (s: string) => [...s].filter((_, i) => (i + 1) & i).join("");
  if (level === 3) return { Position: syndrome(given), "The data": data(flip(given, syndrome(given) - 1)) };
  const word = String(m.asks[1].answer);
  return { "Code word": syndrome(word) === 0 && data(word) === given ? word : "not a code word" };
});
again("delays", (q) => {
  const b = bold(q).map((s) => nums(s)[0]), [bytes, mbps, km] = b, links = /(\d+) links/.exec(q) ? +/(\d+) links/.exec(q)![1] : 1, packets = +(/(\d+) packets\*\*/.exec(q)?.[1] ?? 1), tt = (bytes * 8) / (mbps * 1000), tp = km / 200;
  const free = Array(links).fill(0);
  let end = 0;
  for (let p = 0; p < packets; p++) { let t = 0; for (let l = 0; l < links; l++) { free[l] = Math.max(t, free[l]) + tt; t = free[l] + tp; } end = t; }
  return { Transmission: tt, Propagation: tp, Until: end, "From the first": end };
});
again("sliding-window", (q, m) => {
  const b = bold(q).map((s) => nums(s)[0]), tt = b[0] / b[1], tp = b[2], w = /stop-and-wait/.test(q) ? 1 : b[3], round = tt + 2 * tp;
  let need = 1;
  while (need * tt < round - 1e-9) need++;
  const bits = (k: number) => { let x = 0; while (2 ** x < k) x++; return x; };
  return { "Time to send": tt, "Share of": Math.min(100, (100 * w * tt) / round), "Smallest window": need, "Bits for": bits(m.asks.some((a) => /Go-Back/.test(a.label)) ? need + 1 : 2 * need) };
});
again("tcp-congestion", (q, m) => {
  const losses = [...q.matchAll(/\*\*(timeout|three duplicate ACKs)\*\* in round \*\*(\d+)/g)].map((x) => ({ kind: x[1] as "timeout", round: +x[2] })), last = nums(m.asks[0].label)[0];
  const t = TEXTBOOK.tcp.run({ variant: /Reno/.test(q) ? "Reno" : "Tahoe", cwnd: 1, ssthresh: nums(bold(q)[1])[0], rounds: last, losses }, q)!, line = t.steps[1].explain.split("\n").at(-1)!.split("|");
  const first = t.steps[1].explain.split("\n").find((l) => /congestion avoidance/.test(l))!.split("|");
  return { Congestion: +line[2], Threshold: +line[3], "First round": +first[1] };
});
again("shortest-paths", (q, m) => {
  const f = m.figure!;
  if (f.kind !== "graph") return null;
  const to = f.nodes.at(-1)!, ways: [number, string][] = [], go = (at: string, d: number, way: string) => (at === to ? ways.push([d, way]) : f.edges.forEach(([a, b, w]) => [[a, b], [b, a]].forEach(([x, y]) => x === at && !way.includes(y) && go(y, d + w, way + y))));
  go("A", 0, "A");
  const best = ways.sort((a, b) => a[0] - b[0])[0], t = TEXTBOOK.dijkstra.run({ directed: false, edges: f.edges.map(([from, to2, weight]) => ({ from, to: to2, weight })), source: "A", target: to }, q)!;
  return { Distance: best[0], "Shortest path": [...best[1]].join(" "), Order: t.steps[1].explain.split("\n").filter((l) => /^\| [A-H] /.test(l)).map((l) => l[2]).join(" ") };
});
again("candidate-keys", (q, m) => {
  const fds = [...q.matchAll(/- (\w+) → (\w+)/g)].map((x) => ({ left: [...x[1]], right: [...x[2]] })), t = TEXTBOOK.keys.run({ attributes: /R\((.+?)\)/.exec(q)![1].split(", "), dependencies: fds }, q)!;
  const found = /Candidate keys: \*\*(.+?)\*\*/.exec(t.answer)![1].split(", "), one = m.asks[2];
  return { "Number of candidate": found.length, [one.label]: [one.answer, ...(one.kind === "text" ? one.also ?? [] : [])].sort().join() === [...found].sort().join() ? one.answer : found.join(), "Highest normal": /form: \*\*(\w+)/.exec(t.answer)![1] };
});
again("serializability", (q, m) => {
  const ops = bold(q).at(-1)!.split(", ").map((s) => ({ k: s[0], t: s[1], on: s[3] })), reads = (list: typeof ops) => { const order: string[] = []; for (const o of ops) for (const p of ops) if (o.t !== p.t && o.on === p.on && o.k + p.k !== "RR") order.push(list.indexOf(o) < list.indexOf(p) ? `${ops.indexOf(o)}<${ops.indexOf(p)}` : ""); return order.join(); };
  const perm = (xs: string[]): string[][] => (xs.length ? xs.flatMap((x) => perm(xs.filter((y) => y !== x)).map((r) => [x, ...r])) : [[]]);
  const good = perm([...new Set(ops.map((o) => o.t))].sort()).filter((o) => reads(o.flatMap((t) => ops.filter((x) => x.t === t))) === reads(ops)).map((o) => o.map((t) => `T${t}`).join(" ")), a = m.asks[2];
  return { Conflict: good.length ? "yes" : "no", ...(a ? { "A serial": [a.answer, ...(a.kind === "text" ? a.also ?? [] : [])].sort().join() === good.sort().join() ? a.answer : good.join() } : {}) };
});
again("b-plus-tree-order", (q, _, level) => {
  const b = bold(q).map((s) => nums(s)[0]), [B, K, P, R, n] = b;
  let p = 0, k = 0, levels = 1;
  while ((p + 1) * P + p * K <= B) p++;
  while (level > 1 && (k + 1) * (K + R) + P <= B) k++;
  for (let room = k; level === 3 && room < n; room *= p) levels++;
  return { "Most block": p, ...(level > 1 ? { "Most keys": k } : {}), ...(level === 3 ? { Levels: levels } : {}) };
});
again("hashing", (q, m) => {
  const size = nums(bold(q)[0])[0], keys = nums(bold(q)[1]), t: (number | undefined)[] = Array(size).fill(undefined), where = new Map<number, number>();
  let hits = 0;
  for (const k of keys) { let i = 0; const at = () => (/double/.test(q) ? k + i * (7 - (k % 7)) : /quadratic/.test(q) ? k + i * i : k + i) % size; while (t[at()] !== undefined) { i++; hits++; } t[at()] = k; where.set(k, at()); }
  return { "Place of": where.get(nums(m.asks[0].label)[0]), Collisions: hits, "Key in the first": t.find((x) => x !== undefined) };
});
again("heaps", (q) => {
  const keys = nums(bold(q)[0]), build = /build-heap/.test(q);
  let h: number[] = [], swaps = 0;
  const sink = (a: number[], i: number): void => { const c = a[2 * i + 2] > a[2 * i + 1] ? 2 * i + 2 : 2 * i + 1; if (c < a.length && a[c] > a[i]) { [a[c], a[i]] = [a[i], a[c]]; swaps++; sink(a, c); } };
  const rise = (i: number): void => { const p = Math.floor((i - 1) / 2); if (i > 0 && h[p] < h[i]) { [h[p], h[i]] = [h[i], h[p]]; swaps++; rise(p); } };
  if (build) { h = [...keys]; for (let i = keys.length - 1; i >= 0; i--) sink(h, i); } else keys.forEach((k) => rise(h.push(k) - 1));
  const count = swaps, rest = [h.at(-1)!, ...h.slice(1, -1)];
  sink(rest, 0);
  return { "The heap as": h.join(", "), Swaps: count, "The heap after": rest.join(", ") };
});
again("tree-traversals", (q, m) => {
  const [ino, other] = bold(q).map((s) => s.replace(/ /g, "")), pre = /Preorder/.test(q);
  let deep = 0, leaves = 0;
  const make = (i: string, o: string, level: number): string => { if (!i) return ""; deep = Math.max(deep, level); if (i.length === 1) leaves++; const r = pre ? o[0] : o.at(-1)!, n = i.indexOf(r), rest = pre ? o.slice(1) : o.slice(0, -1), l = make(i.slice(0, n), rest.slice(0, n), level + 1), g = make(i.slice(n + 1), rest.slice(n), level + 1); return pre ? l + g + r : r + l + g; };
  return { Its: [...make(ino, other, 1)].join(" "), Levels: deep, Number: m.asks[2] && leaves };
});
again("binary-search-trees", (q, m) => {
  const keys = nums(bold(q)[0]), pre = (k: number[]): number[] => (k.length ? [k[0], ...pre(k.filter((x) => x < k[0])), ...pre(k.filter((x) => x > k[0]))] : []), depth = (x: number, k = keys): number => (k[0] === x ? 1 : 1 + depth(x, k.filter((y) => y < k[0] === x < k[0] && y !== k[0]))), d = keys.map((k) => depth(k));
  return { Levels: Math.max(...d), "Keys compared": m.asks[1].label.startsWith("Keys") ? depth(nums(m.asks[1].label)[0]) : 0, "Its preorder": pre(keys).join(", "), Average: total(d) / d.length };
});
again("minimum-spanning-tree", (_, m) => {
  const f = m.figure!;
  if (f.kind !== "graph") return null;
  const inside = new Set([f.nodes[0]]), took: number[] = [];
  while (inside.size < f.nodes.length) { const e = f.edges.filter(([a, b]) => inside.has(a) !== inside.has(b)).sort((a, b) => a[2] - b[2])[0]; inside.add(e[0]).add(e[1]); took.push(e[2]); }
  return { Weight: total(took), Heaviest: Math.max(...took), Edges: f.edges.filter((e) => took.includes(e[2])).sort((a, b) => a[2] - b[2]).map((e) => e[0] + e[1]).join(", ") };
});
again("edit-distance-lcs", (q) => {
  const [a, b] = bold(q), kind = /edits/.test(q) ? "edit" : "lcs";
  return { [kind === "edit" ? "Edit" : "Length"]: nums(TEXTBOOK[kind].run({ a, b }, q)!.answer)[0] };
});
again("knapsack", (q) => {
  const lines = q.split("\n").filter((l) => /^\| (Weight|Value)/.test(l)).map((l) => nums(l.replace("(kg)", ""))), t = TEXTBOOK.knapsack.run({ capacity: nums(bold(q)[0])[0], items: lines[0].map((weight, i) => ({ weight, value: lines[1][i] })) }, q)!;
  return { "Best value": nums(t.answer)[0], "Items to take": [...t.answer.matchAll(/item (\d)/g)].map((x) => x[1]).join(", ") };
});
again("master-theorem", (q, m) => {
  // By adding up the levels for a large n, and seeing which option stays in step.
  const g = /= (\d*)\\,T\(n\/(\d)\) \+ (.+)\$\$/.exec(q)!, a = +(g[1] || 1), b = +g[2], f = (lg: number) => (g[3] === "1" ? 0 : g[3] === "n" ? lg : lg * +/\{(.+)\}/.exec(g[3])![1]), lb = Math.log(b);
  const T = (k: number) => { let best = 0; const logs = range(k + 1).map((i) => i * Math.log(a) + f((k - i) * lb)); best = Math.max(...logs); return best + Math.log(total(logs.map((x) => Math.exp(x - best)))); };
  // The options are rounded to two places.
  const exact = (x: number) => (Math.abs(x - Math.log(a) / lb) < 0.006 ? Math.log(a) / lb : x);
  const size = (o: string, k: number) => { const s = o.slice(2, -1), n = k * lb; return (/^1|^log/.test(s) ? 0 : n * exact(+(/\^([\d.]+)/.exec(s)?.[1] ?? 1))) + (/log/.test(s) ? Math.log(n) : 0); };
  const ask = m.asks[1];
  if (ask.kind !== "choice") return null;
  return { "T(n)": [...ask.options].sort((x, y) => Math.abs(T(400) - T(200) - size(x, 400) + size(x, 200)) - Math.abs(T(400) - T(200) - size(y, 400) + size(y, 200)))[0] };
});
again("cache-address", (q) => {
  const bytes = (s: string) => nums(s)[0] * (/MB/.test(s) ? 2 ** 20 : /KB/.test(s) ? 1024 : 1), b = bold(q), ways = /way/.test(b[2]) ? nums(b[2])[0] : 1, lines = bytes(b[0]) / bytes(b[1]), tag = nums(b[3])[0] - Math.log2(bytes(b[0]) / ways);
  return { Offset: Math.log2(bytes(b[1])), "Set index": Math.log2(lines / ways), "Line index": Math.log2(lines), Tag: tag, Memory: (lines * (tag + 1)) / 1024 };
});
again("cache-hits", (q) => {
  const lines = nums(bold(q)[0])[0], ways = /(\d)-way/.test(q) ? +/(\d)-way/.exec(q)![1] : 1, blocks = nums(bold(q).at(-1)!), sets = lines / ways;
  // A hit: since it was last there, fewer than `ways` others of its set came by.
  const hits = blocks.filter((b, i) => { const last = blocks.lastIndexOf(b, i - 1); return i > 0 && last >= 0 && new Set(blocks.slice(last + 1, i).filter((x) => x % sets === b % sets)).size < ways; }).length;
  return { Hits: hits, "Hit rate": (100 * hits) / blocks.length };
});
again("average-access-time", (q, _, level) => {
  const b = bold(q).map((s) => nums(s)[0]);
  if (level === 1) return { Average: b[0] * (1 - b[1] / 100) + (b[0] + b[2]) * (b[1] / 100) };
  const [h1, m1, h2, m2, mem] = b, x = m1 / 100, y = m2 / 100, t = (1 - x) * h1 + x * (1 - y) * (h1 + h2) + x * y * (h1 + h2 + mem);
  return { Average: t, Share: 100 * x * y, ...(level === 3 ? { Cycles: b[6] + (1 + b[7] / 100) * (t - h1) } : {}) };
});
again("ieee-754", (q) => {
  const hex = /0x([0-9A-F]{8})/.exec(q)?.[1], read = (h: string) => { const v = parseInt(h, 16), e = (v >>> 23) & 255; return { x: (v >>> 31 ? -1 : 1) * (1 + (v & 0x7fffff) / 2 ** 23) * 2 ** (e - 127), e }; };
  if (hex) return { "Exponent, without": read(hex).e - 127, "The number": read(hex).x };
  const x = +bold(q)[0], e = Math.floor(Math.log2(Math.abs(x))) + 127, bits = (x < 0 ? 2 ** 31 : 0) + e * 2 ** 23 + (Math.abs(x) / 2 ** (e - 127) - 1) * 2 ** 23;
  return { "Exponent field": e.toString(2).padStart(8, "0"), "All 32": bits.toString(16).toUpperCase().padStart(8, "0") };
});
again("pipelines", (q, _, level) => {
  const b = bold(q), stages = nums(b[0]), latch = /registers between/.test(q) ? nums(b[1])[0] : 0, cycle = Math.max(...stages) + latch, rest = b.slice(latch ? 2 : 1).map((s) => nums(s)[0]);
  if (level === 3) return { Length: cycle, Cycles: 1 + (rest[0] * rest[1]) / 100, Speedup: total(stages) / (cycle * (1 + (rest[0] * rest[1]) / 100)) };
  let at = 0;
  for (let i = 0; i < rest[0]; i++) at = i ? at + cycle : stages.length * cycle;
  return { Length: cycle, "Time for all": at, Speedup: (rest[0] * total(stages)) / at };
});
again("k-map", (q, m) => {
  const names = /F\((.+?)\)/.exec(q)![1].replace(/, /g, ""), ones = nums(/m\((.+?)\)/.exec(q)![1]), any = /d\((.+?)\)/.exec(q), free = any ? nums(any[1]) : [], a = m.asks[0];
  if (a.kind !== "logic") return null;
  const f = readFormula(a.answer, names)!, right = range(2 ** names.length).every((r) => free.includes(r) || f.value(r) === ones.includes(r));
  // No product less, and none of them with a letter less.
  const terms = a.answer.split(" + "), fits = (t: string) => { const g = readFormula(t, names)!; return range(2 ** names.length).every((r) => !g.value(r) || ones.includes(r) || free.includes(r)); };
  const tight = terms.every((t) => (t.match(/[A-D]'?/g) ?? []).every((c) => t === c || !fits(t.replace(c, "")))) && terms.every((t) => { const g = readFormula(terms.filter((x) => x !== t).join(" + ") || "0", names)!; return ones.some((r) => !g.value(r)); });
  return { "F =": right && tight && f.letters === a.letters ? a.answer : "not the shortest" };
});
again("number-bases", (q) => {
  const [, s, b] = /\((\S+?)\)_\{(\d+)\}/.exec(q)!, [w, p = ""] = s.split("."), x = [...w].reduce((v, d) => v * +b + parseInt(d, 16), 0) + [...p].reduceRight((v, d) => (v + parseInt(d, 16)) / +b, 0);
  const show = (n: number) => { let i = Math.floor(x), f = x - i, out = "", tail = ""; do { out = "0123456789ABCDEF"[i % n] + out; i = Math.floor(i / n); } while (i); while (f) { tail += "0123456789ABCDEF"[Math.floor(f * n)]; f = (f * n) % 1; } return out + (tail && `.${tail}`); };
  return { "In decimal": x, "In binary": show(2), "In octal": show(8), "In hex": show(16) };
});
again("twos-complement", (q, _, level) => {
  const b = bold(q).map((s) => nums(s)[0]), [bits, x, y] = level === 1 ? [b[1], b[0], 0] : b, show = (v: number) => BigInt.asUintN(bits, BigInt(v)).toString(2).padStart(bits, "0"), s = Number(BigInt.asIntN(bits, BigInt(x + y)));
  return { "Two's": show(x), Smallest: -(2 ** (bits - 1)), [`${x} in`]: show(x), "Bits of": show(x + y), "The sum": s, Overflow: s === x + y ? "no" : "yes" };
});
again("confusion-matrix", (q) => {
  const [[, tp, fn], [, fp, tn]] = rows(q).map((r) => r.map(Number)), p = tp / (tp + fp), r = tp / (tp + fn);
  return { "Accuracy of": (fp + tn) / (tp + fn + fp + tn), Precision: p, Recall: r, F1: 2 / (1 / p + 1 / r) };
});
again("information-gain", (q) => {
  const all = rows(q).filter((r) => /^\d+$/.test(r[1])).map((r) => r.map((c, i) => (i ? +c : c)) as [string, number, number]), a = all.filter((r) => /low|middle|high/.test(r[0])), b = all.filter((r) => /yes|no/.test(r[0])), H = (c: number[]) => total(c.filter(Boolean).map((x) => (x / total(c)) * Math.log2(total(c) / x)));
  // The gain is what two things say about each other: H(X) + H(Y) − H(X, Y).
  const g = (t: typeof a) => H([total(t.map((r) => r[1])), total(t.map((r) => r[2]))]) + H(t.map((r) => r[1] + r[2])) - H(t.flatMap((r) => [r[1], r[2]]));
  return { Entropy: H([total(a.map((r) => r[1])), total(a.map((r) => r[2]))]), "Information gain": g(a), "The tree": b.length && g(a) > g(b) ? "attendance" : "homework" };
});
again("gradient-descent", (q, _, level) => {
  const lines = q.split("\n").filter((l) => l.startsWith("|")), xs = nums(lines[0]), ys = nums(lines[2]), L = (w: number, b: number) => total(xs.map((x, i) => (w * x + b - ys[i]) ** 2)) / xs.length, e = 1e-4;
  const slope = (w: number, b: number) => [(L(w + e, b) - L(w - e, b)) / (2 * e), (L(w, b + e) - L(w, b - e)) / (2 * e)];
  if (level < 3) { const [w, b] = [0, 1].map((i) => +bold(q)[i].split("= ")[1]), rate = +bold(q)[2], [dw, db] = slope(w, b), r = (x: number) => +x.toFixed(6); return { Loss: L(w, b), "New w": r(w - rate * dw), "New b": r(b - rate * db) }; }
  const n = xs.length, d = n * total(xs.map((x) => x * x)) - total(xs) ** 2, w = (n * total(xs.map((x, i) => x * ys[i])) - total(xs) * total(ys)) / d, b = (total(ys) - w * total(xs)) / n;
  return { w, b, Prediction: 10 * w + b };
});
again("convolution-layers", (q) => {
  const [size, ch] = [nums(bold(q)[0])[0], nums(bold(q)[0])[2]], [f, k, s, p] = bold(q).slice(1).map((x) => nums(x)[0]);
  let w = 0;
  for (let at = -p; at + k <= size + p; at += s) w++;
  return { Width: w, Parameters: f * k * k * ch + f, Numbers: Math.floor(w / 2) ** 2 * f };
});
again("eigenvalues", (q, _, level) => {
  const m = /matrix\}(.+?)\\end/.exec(q)![1].split("\\\\").map(nums), cof = (a: number[][]) => a.length === 2 ? a[0][0] * a[1][1] - a[0][1] * a[1][0] : range(3).reduce((s, i) => s + a[0][i] * a[1][(i + 1) % 3] * a[2][(i + 2) % 3] - a[0][i] * a[1][(i + 2) % 3] * a[2][(i + 1) % 3], 0), d = cof(m);
  if (level === 3) return { "det A": d, "det (2": 8 * d, "det (3": 27 * d, Sum: m[0][0] + m[1][1] + m[2][2], Product: d };
  const roots = range(81).map((i) => i - 40).filter((x) => cof(m.map((r, i) => r.map((v, j) => v - (i === j ? x : 0)))) === 0);
  return { "det A": d, Smaller: roots[0], Larger: roots[1], Trace: m[0][0] ** 2 + 2 * m[0][1] * m[1][0] + m[1][1] ** 2 };
});
again("bayes-theorem", (q, m, level) => {
  const b = bold(q).map((s) => nums(s)[0] / 100), pc = (x: number, all: number) => (100 * x) / all;
  if (level < 3) { const yes = b[0] * b[1], no = (1 - b[0]) * b[2]; return { "Share of": 100 * (yes + no), "Chance that": pc(yes, yes + no), "The same": pc(yes * b[1], yes * b[1] + no * b[2]) }; }
  const r = rows(q).map((x) => [nums(x[1])[0], nums(x[2])[0]]), bad = r.map(([s, f]) => s * f), good = r.map(([s, f]) => s * (100 - f));
  return { "Chance that": total(bad) / 100, "It is faulty": pc(bad["ABC".indexOf(m.asks[1].label.at(-1)!)], total(bad)), "It is fine": pc(good[0], total(good)) };
});
again("binomial-poisson", (q, m) => {
  const b = bold(q).map((s) => nums(s)[0]), k = nums(m.asks[0].label)[0];
  if (/packets/.test(q)) {
    // Packet by packet.
    let p = [1];
    for (let i = 0; i < b[1]; i++) p = range(p.length + 1).map((j) => (p[j] ?? 0) * (1 - b[0]) + (p[j - 1] ?? 0) * b[0]);
    return { Exactly: p[k], "At least": total(p.slice(k)), Variance: total(p.map((x, i) => x * (i - b[0] * b[1]) ** 2)) };
  }
  const l = b[0] * (/seconds/.test(bold(q)[1]) ? b[1] / 60 : b[1]), P = range(k + 1).reduce<number[]>((a, i) => [...a, i ? (a[i - 1] * l) / i : Math.exp(-l)], []);
  return { "Chance of exactly": P[k], "Chance of at most": total(P), "Chance that none": Math.exp(-b[0] * (nums(m.asks[2]?.label ?? "0")[0] / 60)) };
});
again("numerical-methods", (q) => {
  const run = (s: string, x: number) => total([...s.replace(/ /g, "").replace(/(?!^)-/g, "+-").split("+").filter(Boolean)].map((t) => { const g = /^(-?)([\d.]*)(x?)(?:\^(\d))?$/.exec(t)!; return (g[1] ? -1 : 1) * +(g[2] || 1) * (g[3] ? x ** +(g[4] ?? 1) : 1); }));
  if (/int/.test(q)) { const [, a, b, f] = /_\{(.+?)\}\^\{(.+?)\} \((.+)\)\\,/.exec(q)!, w = (+b - +a) / 4, y = range(5).map((i) => run(f, +a + i * w)), anti = (x: number) => { let s = 0; const N = 2000, h = (x - +a) / N; for (let i = 0; i < N; i++) s += h * run(f, +a + (i + 0.5) * h); return s; }; const simp = ((y[0] + 4 * y[1] + 2 * y[2] + 4 * y[3] + y[4]) * w) / 3; return { Trapezoidal: total(range(4).map((i) => ((y[i] + y[i + 1]) / 2) * w)), Simpson: Math.abs(anti(+b) - simp) < 1e-3 ? simp : anti(+b) }; }
  const f = /= (x.+?)\$/.exec(q)![1], [x0] = nums(/x_0 = (\d+)/.exec(q)![1]), next = (x: number) => x - run(f, x) / ((run(f, x + 1e-5) - run(f, x - 1e-5)) / 2e-5), r = (x: number) => x;
  return { "x₁": r(next(x0)), "x₂": r(next(next(x0))) };
});
again("thevenin", (q, _, level) => {
  const [V, r1, r2, rl] = bold(q).map((s) => nums(s.split("=").at(-1)!)[0]), th = V * (1 - r1 / (r1 + r2)), rt = 1 / (1 / r1 + 1 / r2), par = level > 1 ? 1 / (1 / r2 + 1 / rl) : r2;
  return { "Voltage across R": th, Current: V / (r1 + r2), "Thevenin v": th, "Thevenin r": rt, "Voltage across the": (V * par) / (r1 + par), Largest: (th / 2) ** 2 / rt };
});
again("rc-circuits", (q, m) => {
  const falls = /discharged/.test(q), b = bold(q).map((s) => nums(s)[0]), [C, V, R] = b, tau = (R * C) / 1, t = nums(m.asks[1].label)[0], v = (x: number) => (falls ? V : 0) * Math.exp(-x / tau) + (falls ? 0 : V) * -Math.expm1(-x / tau), goal = nums(m.asks[2]?.label ?? "1")[0];
  let [lo, hi] = [0, 20 * tau];
  for (let i = 0; i < 100; i++) { const mid = (lo + hi) / 2; if (falls ? v(mid) > goal : v(mid) < goal) lo = mid; else hi = mid; }
  return { "Time constant": tau, "Voltage after": v(t), "Time until": lo };
});
again("rlc-resonance", (q, m) => {
  const [R, L, C] = bold(q).map((s) => nums(s)[0]), w0 = 1e3 * Math.sqrt(1e3) / Math.sqrt(L * C) , f0 = w0 / (2 * Math.PI), f = nums(m.asks[1].label)[0] * 1000, w = 2 * Math.PI * f, X = w * L * 1e-3 - 1e6 / (w * C);
  return { Resonant: f0, [`Impedance at ${f / 1000}`]: Math.sqrt(R * R + X * X), "Impedance at res": R, At: X > 0 ? "coil" : "capacitor", Quality: (w0 * L * 1e-3) / R, Bandwidth: R / (L * 1e-3) / (2 * Math.PI) };
});
