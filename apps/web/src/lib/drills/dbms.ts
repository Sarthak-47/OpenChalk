import { TEXTBOOK } from "../math/algorithms";
import { table, type Drill, type Luck } from "./types";

const course = "Databases";

/* ---------- functional dependencies ---------- */

interface Fd { left: string; right: string }
const sorted = (s: string) => [...new Set(s)].sort().join("");
export function closure(start: string, fds: Fd[]): string {
  let got = start;
  for (let before = ""; before !== got; ) {
    before = got;
    for (const f of fds) if ([...f.left].every((x) => got.includes(x))) got = sorted(got + f.right);
  }
  return sorted(got);
}
const subsets = (s: string): string[] => [...s].reduce<string[]>((all, c) => [...all, ...all.map((x) => x + c)], [""]).filter(Boolean).sort((a, b) => a.length - b.length || a.localeCompare(b));
export function keysOf(all: string, fds: Fd[]): string[] {
  const full = subsets(all).filter((s) => closure(s, fds) === all);
  return full.filter((s) => !full.some((k) => k !== s && [...k].every((x) => s.includes(x))));
}
export const FORMS = ["1NF", "2NF", "3NF", "BCNF"];
/** By the definitions, over every dependency that follows. */
export function formOf(all: string, fds: Fd[]): string {
  const keys = keysOf(all, fds), prime = new Set(keys.join("")), follow = subsets(all).flatMap((l) => [...closure(l, fds)].filter((r) => !l.includes(r)).map((r) => ({ l, r })));
  const isSuper = (l: string) => closure(l, fds) === all, partOfKey = (l: string) => keys.some((k) => l !== k && [...l].every((x) => k.includes(x)));
  if (follow.some(({ l, r }) => !prime.has(r) && partOfKey(l))) return "1NF";
  if (follow.some(({ l, r }) => !prime.has(r) && !isSuper(l))) return "2NF";
  return follow.some(({ l }) => !isSuper(l)) ? "3NF" : "BCNF";
}

function relation(luck: Luck, attributes: number, n: number): { all: string; fds: Fd[] } | null {
  const all = "ABCDEF".slice(0, attributes), fds: Fd[] = [];
  while (fds.length < n) {
    const left = sorted(luck.shuffle([...all]).slice(0, luck.next() < 0.6 ? 1 : 2).join("")), rest = [...all].filter((x) => !left.includes(x)), right = sorted(luck.shuffle(rest).slice(0, luck.next() < 0.7 ? 1 : 2).join(""));
    if (fds.some((f) => f.left === left)) continue;
    fds.push({ left, right });
  }
  // None that follows from the others.
  return fds.some((f) => [...f.right].some((r) => closure(f.left, fds.map((g) => (g === f ? { ...g, right: g.right.replace(r, "") } : g))).includes(r))) ? null : { all, fds };
}

const keys: Drill = {
  id: "candidate-keys",
  course,
  title: "Keys and normal forms",
  about: "Closures, candidate keys and the highest normal form",
  make(luck, level) {
    const r = relation(luck, level === 1 ? 4 : 5, level === 1 ? 3 : level === 2 ? 4 : 5);
    if (!r) return null;
    const { all, fds } = r, found = keysOf(all, fds), form = formOf(all, fds);
    if (found.length > (level === 3 ? 4 : 2) || (level === 3 && found.length < 2) || (form === "1NF" && luck.next() < 0.6)) return null;
    const start = luck.pick(subsets(all).filter((s) => s.length <= 2 && closure(s, fds).length > s.length && closure(s, fds) !== all));
    if (!start) return null;
    const c = closure(start, fds), question = `The relation **R(${[...all].join(", ")})** has these functional dependencies:\n\n${fds.map((f) => `- ${f.left} → ${f.right}`).join("\n")}`;
    const t = TEXTBOOK.keys.run({ attributes: [...all], dependencies: fds.map((f) => ({ left: [...f.left], right: [...f.right] })) }, question)!;
    const at = FORMS.indexOf(form), once = fds.filter((f) => [...f.left].every((x) => start.includes(x))).reduce((s, f) => s + f.right, start);
    return {
      question,
      asks: [
        { label: `Closure of ${start}`, kind: "text", answer: c, form: "ABC", compare: "set", slips: [[once, "Go through the dependencies again with what you have now, until nothing new comes."]] },
        { label: "Number of candidate keys", kind: "number", answer: found.length },
        { label: found.length > 1 ? "One candidate key" : "The candidate key", kind: "text", answer: found[0], form: "AB", compare: "set", also: found.slice(1), slips: subsets(all).filter((s) => closure(s, fds) === all && !found.includes(s)).map((s): [string, string] => [s, "That determines everything, but something can be left out of it."]) },
        { label: "Highest normal form", kind: "choice", options: FORMS, answer: form, slips: FORMS.map((f, i): [string, string] => [f, i < at ? "It is in that form, and in a higher one too." : "A dependency breaks that form. Check each one against the keys."]).filter((_, i) => i !== at) },
      ],
      idea: t.concept,
      steps: [{ title: `The closure of ${start}`, explain: `Start with ${start} and add the right side of every dependency whose left side is there already: ${start}⁺ = **${c}**.` }, ...t.steps.map((s, i) => (i === 1 ? { ...s, explain: `${s.explain}\n\nSo there ${found.length > 1 ? `are ${found.length} candidate keys` : "is 1 candidate key"}: ${found.join(", ")}.` } : s))],
    };
  },
};

/* ---------- schedules ---------- */

interface Op { t: number; kind: "R" | "W"; on: string }
export function conflicts(ops: Op[]): Set<string> {
  const out = new Set<string>();
  ops.forEach((a, i) => ops.slice(i + 1).forEach((b) => a.t !== b.t && a.on === b.on && (a.kind === "W" || b.kind === "W") && out.add(`${a.t}${b.t}`)));
  return out;
}
const orders = (xs: number[]): number[][] => (xs.length < 2 ? [xs] : xs.flatMap((x) => orders(xs.filter((y) => y !== x)).map((o) => [x, ...o])));
/** Every order of the transactions, one after the other, that keeps all conflicts as they are. */
export const serialOrders = (ops: Op[]) => orders([...new Set(ops.map((o) => o.t))].sort()).filter((o) => [...conflicts(ops)].every((e) => o.indexOf(Number(e[0])) < o.indexOf(Number(e[1]))));

const serial: Drill = {
  id: "serializability",
  course,
  title: "Conflict serializability",
  about: "Draw the precedence graph and find the order",
  make(luck, level) {
    const n = level === 3 ? 4 : 3, items = level === 1 ? ["A", "B"] : ["A", "B", "C"], len = [6, 8, 10][level - 1];
    const ops: Op[] = Array.from({ length: len }, () => ({ t: luck.int(1, n), kind: luck.next() < 0.5 ? "R" : "W", on: luck.pick(items) }));
    if (new Set(ops.map((o) => o.t)).size < n || new Set(ops.map((o) => `${o.t}${o.kind}${o.on}`)).size < len) return null;
    const edges = [...conflicts(ops)].sort(), good = serialOrders(ops);
    if (edges.length < 2 || edges.length > n + 2 || (!good.length && luck.next() < 0.4)) return null;
    const names = Array.from({ length: n }, (_, i) => `T${i + 1}`), figure = { kind: "graph" as const, nodes: names, edges: edges.map((e): [string, string, number] => [`T${e[0]}`, `T${e[1]}`, 0]), directed: true };
    const show = (o: Op) => `${o.kind}${o.t}(${o.on})`;
    const rows = edges.map((e) => {
      const [i, j] = [Number(e[0]), Number(e[1])], a = ops.findIndex((x, k) => x.t === i && ops.slice(k + 1).some((y) => y.t === j && y.on === x.on && (x.kind === "W" || y.kind === "W"))), x = ops[a], y = ops.slice(a + 1).find((z) => z.t === j && z.on === x.on && (x.kind === "W" || z.kind === "W"))!;
      return [`T${i} → T${j}`, `${show(x)} before ${show(y)}`];
    });
    // Two that go in both directions, or a longer way round.
    const rest = names.map((_, i) => i + 1);
    for (let out = true; out; ) {
      const free = rest.findIndex((t) => !edges.some((e) => Number(e[1]) === t && rest.includes(Number(e[0]))) || !edges.some((e) => Number(e[0]) === t && rest.includes(Number(e[1]))));
      out = free >= 0;
      if (out) rest.splice(free, 1);
    }
    return {
      question: `R1(A) means that transaction 1 reads A, W1(A) that it writes A. This is the schedule:\n\n**${ops.map(show).join(", ")}**`,
      asks: [
        { label: "Arrows in the precedence graph", kind: "number", answer: edges.length },
        { label: "Conflict serializable?", kind: "choice", options: ["yes", "no"], answer: good.length ? "yes" : "no" },
        ...(good.length ? [{ label: "A serial order with the same conflicts", kind: "text" as const, answer: good[0].map((t) => `T${t}`).join(" "), form: names.join(" "), compare: "loose" as const, also: good.slice(1).map((o) => o.map((t) => `T${t}`).join(" ")) }] : []),
      ],
      idea: "Two steps are in conflict when different transactions touch the same item and at least one writes. Each conflict is an arrow from the earlier to the later. Without a cycle, any order that follows the arrows will do.",
      steps: [
        { title: "Find the conflicts", explain: `${table(["Arrow", "Because, for example"], rows)}\n\nEach arrow counts once, however many conflicts it stands for. That makes ${edges.length}.`, figure },
        { title: good.length ? "No cycle" : "There is a cycle", explain: good.length ? `Nobody can go back along the arrows to where they started, so the schedule **is conflict serializable**.` : `${rest.map((t) => `T${t}`).join(" and ")} wait for each other: the arrows lead round from one to the next and back. So the schedule is **not conflict serializable**.` },
        ...(good.length ? [{ title: "The order", explain: `Take a transaction that no arrow points to, cross it out, and go on: **${good[0].map((t) => `T${t}`).join(", ")}**.${good.length > 1 ? ` ${good.length} orders are possible.` : " It is the only one."}` }] : []),
      ],
    };
  },
};

/* ---------- B+ trees ---------- */

const btree: Drill = {
  id: "b-plus-tree-order",
  course,
  title: "B+ tree order and height",
  about: "How many keys fit into a block, and how many levels are needed",
  make(luck, level) {
    const block = luck.pick([512, 1024, 2048, 4096]), key = luck.pick([4, 6, 8, 9, 10, 12, 16, 20]), pointer = luck.pick([4, 6, 7, 8]), record = luck.pick([6, 7, 8, 10]), n = luck.pick([1e4, 5e4, 1e5, 1e6, 5e6]);
    const order = Math.floor((block + key) / (key + pointer)), leaf = Math.floor((block - pointer) / (key + record));
    if (order < 8 || order > 400) return null;
    const counts = [Math.ceil(n / leaf)];
    while (counts[0] > 1) counts.unshift(Math.ceil(counts[0] / order));
    return {
      question: `A B+ tree lies in blocks of **${block} bytes**, one node to a block. A key takes **${key} bytes**, a pointer to another block **${pointer} bytes**${level > 1 ? `, and a pointer to a record **${record} bytes**. A leaf also has one block pointer to the next leaf` : ""}.${level === 3 ? ` The file has **${n.toLocaleString("en-US")} records**, each with a key of its own, and every node is as full as possible.` : ""}`,
      asks: [
        { label: "Most block pointers in an inner node (its order)", kind: "number", answer: order, slips: [[order - 1, "That is the number of keys. There is one pointer more than keys."], [Math.floor(block / (key + pointer)), "There is one key fewer than pointers: $p \\cdot P + (p-1) \\cdot K \\le B$."]] },
        ...(level > 1 ? [{ label: "Most keys in a leaf", kind: "number" as const, answer: leaf, slips: [[Math.floor(block / (key + record)), "Leave room for the pointer to the next leaf."]] as [number, string][] }] : []),
        ...(level === 3 ? [{ label: "Levels of the tree, the leaves included", kind: "number" as const, answer: counts.length, slips: [[counts.length - 1, "Count the leaves as a level too."]] as [number, string][] }] : []),
      ],
      idea: "An inner node with $p$ pointers has $p - 1$ keys, and all of it has to fit into one block.",
      steps: [
        { title: "Inner node", explain: `$${pointer}p + ${key}(p-1) \\le ${block}$, so $p \\le ${block + key} / ${key + pointer} = ${((block + key) / (key + pointer)).toFixed(2)}$: **${order}**.` },
        ...(level > 1 ? [{ title: "Leaf", explain: `$${key + record}k + ${pointer} \\le ${block}$, so $k \\le ${block - pointer} / ${key + record} = ${((block - pointer) / (key + record)).toFixed(2)}$: **${leaf}**.` }] : []),
        ...(level === 3 ? [{ title: "Levels, from the leaves up", explain: table(["Level", "Nodes"], [...counts].reverse().map((c, i) => [i ? `${i} above the leaves` : "leaves", i ? `⌈${counts[counts.length - i].toLocaleString("en-US")} / ${order}⌉ = ${c.toLocaleString("en-US")}` : `⌈${n.toLocaleString("en-US")} / ${leaf}⌉ = ${c.toLocaleString("en-US")}`])) + `\n\nThat makes ${counts.length} levels.` }] : []),
      ],
    };
  },
};

export const DBMS = [keys, serial, btree];
