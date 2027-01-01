import { TEXTBOOK } from "../math/algorithms";
import { drawGraph } from "./networks";
import { mean, table, type Ask, type Drill, type Luck, type Step } from "./types";

const course = "Data structures and algorithms";
type Numbers = [number, string][];

/* ---------- hashing ---------- */

/** Where each key ends up, and every place that was looked at. */
export function probe(keys: number[], size: number, step: (key: number, i: number) => number): { slots: (number | null)[]; tries: number[][] } | null {
  const slots: (number | null)[] = Array(size).fill(null), tries: number[][] = [];
  for (const k of keys) {
    const seen: number[] = [];
    for (let i = 0; ; i++) {
      if (i > 2 * size) return null;
      const at = ((k % size) + step(k, i)) % size;
      seen.push(at);
      if (slots[at] === null) {
        slots[at] = k;
        break;
      }
    }
    tries.push(seen);
  }
  return { slots, tries };
}

const hashing: Drill = {
  id: "hashing",
  course,
  title: "Hash tables",
  about: "Linear, quadratic and double hashing: where each key lands",
  make(luck, level) {
    const size = level === 1 ? 10 : 11, n = [6, 7, 8][level - 1], keys = luck.different(n, 10, 99), how = level === 1 ? "linear" : luck.pick(level === 2 ? ["linear", "quadratic"] : ["quadratic", "double"]);
    const steps: Record<string, [(k: number, i: number) => number, string]> = {
      linear: [(_, i) => i, `$h(k, i) = (k + i) \\bmod ${size}$`],
      quadratic: [(_, i) => i * i, `$h(k, i) = (k + i^2) \\bmod ${size}$`],
      double: [(k, i) => i * (7 - (k % 7)), `$h(k, i) = (k + i \\cdot (7 - k \\bmod 7)) \\bmod ${size}$`],
    };
    const [step, rule] = steps[how], r = probe(keys, size, step);
    if (!r) return null;
    const extra = r.tries.reduce((s, t) => s + t.length - 1, 0);
    if (extra < level + 1 || extra > 14) return null;
    const far = r.tries.reduce((b, t, i) => (t.length >= r.tries[b].length ? i : b), 0), other = probe(keys, size, steps.linear[0]);
    return {
      question: `A hash table has **${size} places**, 0 to ${size - 1}, and is empty. These keys go in, one after the other:\n\n**${keys.join(", ")}**\n\nIt uses **${how === "double" ? "double hashing" : `${how} probing`}** with ${rule}, for i = 0, 1, 2, …`,
      asks: [
        { label: `Place of ${keys[far]}`, kind: "number", answer: r.tries[far].at(-1)!, slips: [[keys[far] % size, "That place is taken already. Go on to the next one to look at."], ...(how !== "linear" && other ? ([[other.tries[far].at(-1)!, "That is where linear probing would put it."]] as Numbers) : [])] },
        { label: "Collisions altogether (places found taken)", kind: "number", answer: extra, slips: [[r.tries.filter((t) => t.length > 1).length, "That is the number of keys that collided. One key can find several places taken."], [extra + n, "Do not count the place where the key finally goes."]] },
        ...(level > 1 ? [{ label: "Key in the first place that is in use", kind: "number" as const, answer: r.slots.find((k) => k !== null)! }] : []),
      ],
      idea: "Work out the first place. As long as it is taken, raise i by 1 and work it out again, always from the first place.",
      steps: [
        { title: "Put in one key after the other", explain: table(["Key", "Looks at", "Goes to"], keys.map((k, i) => [k, r.tries[i].join(", "), `**${r.tries[i].at(-1)}**`])) },
        { title: "The table at the end", explain: table(["Place", ...r.slots.map((_, i) => String(i))], [["Key", ...r.slots.map((k) => k ?? "")]]) },
        { title: "Count the collisions", explain: `Each place that was looked at and found taken: ${r.tries.map((t) => t.length - 1).join(" + ")} = ${extra}.` },
      ],
    };
  },
};

/* ---------- heaps ---------- */

export function heapify(keys: number[]): { heap: number[]; swaps: number; log: string[] } {
  const h = [...keys], log: string[] = [];
  let swaps = 0;
  for (let i = (h.length >> 1) - 1; i >= 0; i--)
    for (let at = i; ; ) {
      const kids = [2 * at + 1, 2 * at + 2].filter((c) => c < h.length), big = kids.reduce((b, c) => (h[c] > h[b] ? c : b), at);
      if (big === at) break;
      log.push(`${h[at]} ↔ ${h[big]}`);
      [h[at], h[big]] = [h[big], h[at]];
      swaps++;
      at = big;
    }
  return { heap: h, swaps, log };
}
export function insertAll(keys: number[]): { heap: number[]; swaps: number } {
  const h: number[] = [];
  let swaps = 0;
  for (const k of keys) {
    let at = h.push(k) - 1;
    for (let up = (at - 1) >> 1; at > 0 && h[up] < h[at]; at = up, up = (at - 1) >> 1) {
      [h[at], h[up]] = [h[up], h[at]];
      swaps++;
    }
  }
  return { heap: h, swaps };
}

const heaps: Drill = {
  id: "heaps",
  course,
  title: "Heaps",
  about: "Build a max-heap, count the swaps, take out the largest",
  make(luck, level) {
    const keys = luck.different([6, 8, 10][level - 1], 1, 60), built = heapify(keys), one = insertAll(keys), bottom = level === 1 || luck.next() < 0.5, { heap, swaps } = bottom ? built : one;
    if (swaps < 2 || built.heap.join() === one.heap.join()) return null;
    const after = (() => {
      const h = [...heap], last = h.pop()!;
      h[0] = last;
      for (let at = 0; ; ) {
        const big = [2 * at + 1, 2 * at + 2].filter((c) => c < h.length).reduce((b, c) => (h[c] > h[b] ? c : b), at);
        if (big === at) return h;
        [h[at], h[big]] = [h[big], h[at]];
        at = big;
      }
    })();
    const grow: (string | number)[][] = [];
    if (!bottom) keys.forEach((k, i) => grow.push([k, insertAll(keys.slice(0, i + 1)).heap.join(", ")]));
    return {
      question: bottom ? `The array **${keys.join(", ")}** is turned into a **max-heap** in place, from the last parent back to the root (build-heap).` : `The keys **${keys.join(", ")}** are put into an empty **max-heap**, one after the other.`,
      asks: [
        { label: "The heap as an array", kind: "text", answer: heap.join(", "), form: keys.map((_, i) => i + 1).join(", "), compare: "list", slips: [[(bottom ? one : built).heap.join(", "), bottom ? "That comes from putting the keys in one after the other. Build-heap sifts down from the last parent." : "That is what build-heap gives. Here each key rises from the end as it comes in."], [[...keys].sort((a, b) => b - a).join(", "), "Sorted is a heap too, but not the one that comes out here."]] },
        { label: "Swaps", kind: "number", answer: swaps },
        ...(level === 3 ? [{ label: "The heap after taking out the largest", kind: "text" as const, answer: after.join(", "), form: after.map((_, i) => i + 1).join(", "), compare: "list" as const }] : []),
      ],
      idea: bottom ? "The parent of place i is at (i − 1) / 2, rounded down. Go from the last parent to the root, and let each one sink below its larger child until both are smaller." : "A new key goes to the end and rises as long as it is larger than its parent.",
      steps: [
        bottom ? { title: "Let the parents sink", explain: `The last parent is ${keys[(keys.length >> 1) - 1]}. The swaps, in order: ${built.log.join(", ")}.` } : { title: "Put in one key after the other", explain: table(["New key", "Heap after it"], grow) },
        { title: "The heap", explain: `**${heap.join(", ")}**, after ${swaps} swaps. Every parent is larger than its children.` },
        ...(level === 3 ? [{ title: "Take out the largest", explain: `${heap[0]} leaves. The last key, ${heap.at(-1)}, goes to the root and sinks: **${after.join(", ")}**.` }] : []),
      ],
    };
  },
};

/* ---------- trees ---------- */

interface Tree { key: string; left?: Tree; right?: Tree }
const grow = (keys: string[], luck: Luck): Tree | undefined => {
  if (!keys.length) return undefined;
  const at = luck.int(Math.floor(keys.length / 4), Math.ceil((keys.length * 3) / 4) - 1);
  return { key: keys[at], left: grow(keys.slice(0, at), luck), right: grow(keys.slice(at + 1), luck) };
};
const walk = (t: Tree | undefined, order: "pre" | "in" | "post"): string[] => (!t ? [] : order === "pre" ? [t.key, ...walk(t.left, order), ...walk(t.right, order)] : order === "in" ? [...walk(t.left, order), t.key, ...walk(t.right, order)] : [...walk(t.left, order), ...walk(t.right, order), t.key]);
const height = (t?: Tree): number => (t ? 1 + Math.max(height(t.left), height(t.right)) : 0);

const traversals: Drill = {
  id: "tree-traversals",
  course,
  title: "Trees from traversals",
  about: "Two orders are given, find the third",
  make(luck, level) {
    const n = [6, 8, 10][level - 1], t = grow(luck.shuffle([..."ABCDEFGHIJ"].slice(0, n)), luck)!, pre = walk(t, "pre"), ino = walk(t, "in"), post = walk(t, "post"), given = level === 1 || luck.next() < 0.5 ? "pre" : "post";
    const h = height(t), leaves = (x?: Tree): number => (!x ? 0 : !x.left && !x.right ? 1 : leaves(x.left) + leaves(x.right));
    if (h > 5 || pre.join() === ino.join()) return null;
    const rows: string[][] = [];
    const split = (x?: Tree) => {
      if (!x || (!x.left && !x.right)) return;
      rows.push([x.key, walk(x.left, "in").join(" ") || "–", walk(x.right, "in").join(" ") || "–"]);
      split(x.left);
      split(x.right);
    };
    split(t);
    const [other, name] = given === "pre" ? [post, "postorder"] : [pre, "preorder"];
    return {
      question: `A binary tree has these orders:\n\n- Inorder: **${ino.join(" ")}**\n- ${given === "pre" ? "Preorder" : "Postorder"}: **${(given === "pre" ? pre : post).join(" ")}**`,
      asks: [
        { label: `Its ${name}`, kind: "text", answer: other.join(" "), form: [...ino].sort().join(" "), compare: "loose", slips: [[[...(given === "pre" ? pre : post)].reverse().join(" "), `Turning the ${given === "pre" ? "preorder" : "postorder"} round puts the right side before the left.`]] },
        { label: "Levels of the tree", kind: "number", answer: h, slips: [[h - 1, "That counts the steps down from the root. The root is a level too."]] },
        ...(level === 3 ? [{ label: "Number of leaves", kind: "number" as const, answer: leaves(t) }] : []),
      ],
      idea: `The ${given === "pre" ? "first key of a preorder" : "last key of a postorder"} is the root. In the inorder, what stands before it is the left side and what stands after it is the right side. Then go on with each side.`,
      steps: [
        { title: "Find the roots one after the other", explain: table(["Root", "Left of it", "Right of it"], rows) },
        { title: "Read the tree", explain: `${name === "postorder" ? "Left side, right side, then the root" : "The root, then the left side, then the right side"}: **${other.join(" ")}**.` },
        { title: "Levels", explain: `The longest way down from ${t.key} passes ${h} keys.${level === 3 ? ` ${leaves(t)} keys have nothing below them.` : ""}` },
      ],
    };
  },
};

/* ---------- spanning trees ---------- */

/** Prim's way, to compare with Kruskal's below. */
export function prim(nodes: string[], edges: [string, string, number][]): number {
  const inside = new Set([nodes[0]]);
  let total = 0;
  while (inside.size < nodes.length) {
    const [a, b, w] = edges.filter(([x, y]) => inside.has(x) !== inside.has(y)).sort((p, q) => p[2] - q[2])[0];
    inside.add(a).add(b);
    total += w;
  }
  return total;
}

const spanning: Drill = {
  id: "minimum-spanning-tree",
  course,
  title: "Minimum spanning trees",
  about: "Kruskal and Prim: weight and order of the edges",
  make(luck, level) {
    const nodes = [..."ABCDEFGH"].slice(0, [5, 6, 7][level - 1]), plain = drawGraph(luck, nodes, [3, 4, 5][level - 1], 9), weights = luck.different(plain.length, 1, 20);
    // No two alike: then there is one tree only, and one order.
    const edges = plain.map(([a, b], i): [string, string, number] => [a, b, weights[i]]);
    const group = new Map(nodes.map((n) => [n, n])), rows: string[][] = [], taken: [string, string, number][] = [];
    for (const [a, b, w] of [...edges].sort((p, q) => p[2] - q[2])) {
      const [x, y] = [group.get(a)!, group.get(b)!];
      if (taken.length === nodes.length - 1) break;
      if (x !== y) {
        taken.push([a, b, w]);
        for (const n of nodes) if (group.get(n) === y) group.set(n, x);
      }
      rows.push([`${a}–${b}`, String(w), x !== y ? "**take it**" : "leave it, it closes a circle"]);
    }
    const total = taken.reduce((s, e) => s + e[2], 0), skipped = rows.some((r) => r[2].startsWith("leave"));
    if (!skipped && level > 1) return null;
    const figure = { kind: "graph" as const, nodes, edges };
    return {
      question: "Find the minimum spanning tree of this graph.",
      figure,
      asks: [
        { label: "Weight of the tree", kind: "number", answer: total, slips: [[[...edges].sort((p, q) => p[2] - q[2]).slice(0, nodes.length - 1).reduce((s, e) => s + e[2], 0), "Those are the lightest edges, but some of them close a circle."]] },
        { label: "Heaviest edge in it", kind: "number", answer: taken.at(-1)![2] },
        ...(level > 1 ? [{ label: "Edges Kruskal takes, in order", kind: "text" as const, answer: taken.map(([a, b]) => a + b).join(", "), form: "AB, CD", compare: "pairs" as const }] : []),
      ],
      idea: "Go through the edges from the lightest to the heaviest. Take each one that joins two parts that are not joined yet.",
      steps: [
        { title: "From the lightest edge up", explain: table(["Edge", "Weight", ""], rows) },
        { title: "The tree", explain: `${nodes.length} nodes need ${nodes.length - 1} edges: $${taken.map((e) => e[2]).join(" + ")} = ${total}$.`, figure: { ...figure, strong: taken.map(([a, b]): [string, string] => [a, b]) } },
      ],
    };
  },
};

/* ---------- dynamic programming ---------- */

const words: Drill = {
  id: "edit-distance-lcs",
  course,
  title: "Edit distance and LCS",
  about: "Fill in the table for two words",
  make(luck, level) {
    const n = [4, 5, 7][level - 1], letters = level === 1 ? "ABC" : "ABCD", word = (k: number) => Array.from({ length: k }, () => luck.pick([...letters])).join(""), a = word(n), b = word(n + luck.int(0, 1)), kind = luck.pick(["edit", "lcs"] as const);
    const best = kind === "edit" ? editDistance(a, b) : lcsLength(a, b);
    if (best < 2 || a === b) return null;
    const question = kind === "edit" ? `How many single-letter edits (insert, delete, replace, each costs 1) turn **${a}** into **${b}** at least?` : `How long is the longest common subsequence of **${a}** and **${b}**? Its letters keep their order but need not stand next to each other.`;
    const t = TEXTBOOK[kind].run({ a, b }, question)!;
    return { question, asks: [{ label: kind === "edit" ? "Edit distance" : "Length of the longest common subsequence", kind: "number", answer: best, slips: kind === "edit" ? [[a.length + b.length - 2 * lcsLength(a, b), "A replace is one edit, not a delete and an insert."]] : [[longestRun(a, b), "That is the longest common piece in one go. The letters may have others between them."]] }], idea: t.concept, steps: t.steps };
  },
};
/** Straight from the definitions, without a table. */
export const editDistance = (a: string, b: string): number => (!a || !b ? a.length + b.length : a[0] === b[0] ? editDistance(a.slice(1), b.slice(1)) : 1 + Math.min(editDistance(a.slice(1), b), editDistance(a, b.slice(1)), editDistance(a.slice(1), b.slice(1))));
export const lcsLength = (a: string, b: string): number => (!a || !b ? 0 : a[0] === b[0] ? 1 + lcsLength(a.slice(1), b.slice(1)) : Math.max(lcsLength(a.slice(1), b), lcsLength(a, b.slice(1))));
const longestRun = (a: string, b: string) => Math.max(0, ...[...a].flatMap((_, i) => [...a.slice(i)].map((_, k) => (b.includes(a.slice(i, i + k + 1)) ? k + 1 : 0))));

const sack: Drill = {
  id: "knapsack",
  course,
  title: "0/1 knapsack",
  about: "Which items to take when not everything fits",
  make(luck, level) {
    const n = [3, 4, 5][level - 1], capacity = [7, 10, 14][level - 1], items = Array.from({ length: n }, () => ({ weight: luck.int(2, level === 1 ? 5 : 8), value: luck.int(3, 20) }));
    const packs = Array.from({ length: 2 ** n }, (_, m) => items.map((_, i) => i).filter((i) => (m >> i) & 1)).map((p) => ({ p, w: p.reduce((s, i) => s + items[i].weight, 0), v: p.reduce((s, i) => s + items[i].value, 0) })).filter((x) => x.w <= capacity).sort((x, y) => y.v - x.v);
    let room = capacity;
    const greedy = [...items].sort((a, b) => b.value / b.weight - a.value / a.weight).reduce((s, x) => (x.weight <= room ? ((room -= x.weight), s + x.value) : s), 0);
    if (packs[0].p.length < 2 || packs[0].p.length === n || packs[0].v === packs[1].v || (level === 3 && greedy === packs[0].v)) return null;
    const question = `A bag carries **${capacity} kg**. Each item can be taken once or not at all.\n\n${table(["Item", ...items.map((_, i) => String(i + 1))], [["Weight (kg)", ...items.map((x) => x.weight)], ["Value", ...items.map((x) => x.value)]])}`;
    const t = TEXTBOOK.knapsack.run({ capacity, items }, question)!;
    return {
      question,
      asks: [
        { label: "Best value", kind: "number", answer: packs[0].v, slips: [[greedy, "That is what comes out when the best value for each kg goes first. Another choice fills the bag better."], [items.reduce((s, x) => s + x.value, 0), "Not everything fits."]] },
        { label: "Items to take", kind: "text", answer: packs[0].p.map((i) => i + 1).join(", "), form: "1, 2", compare: "set" },
      ],
      idea: t.concept,
      steps: t.steps,
    };
  },
};

/* ---------- running time ---------- */

const master: Drill = {
  id: "master-theorem",
  course,
  title: "Recurrences (master theorem)",
  about: "From T(n) = aT(n/b) + f(n) to the running time",
  make(luck, level) {
    const b = luck.pick([2, 3, 4]), c = luck.int(0, 3), want = luck.int(1, 3), a = level === 1 ? b ** luck.int(0, 3) : want === 2 ? b ** c : luck.int(1, 16), e = Math.log(a) / Math.log(b), whole = Math.abs(e - Math.round(e)) < 1e-9;
    if (a > 64 || (!whole && level < 3) || (level === 3 && whole && luck.next() < 0.6)) return null;
    const at = whole ? Math.round(e) : e, power = (x: number) => (x === 0 ? "1" : x === 1 ? "n" : `n^${Number(x.toFixed(2))}`), tex = (x: number) => (x === 0 ? "1" : x === 1 ? "n" : `n^{${Number(x.toFixed(2))}}`), which = Math.abs(at - c) < 1e-9 ? 2 : at > c ? 1 : 3;
    const logs = (x: number) => (x === 0 ? "log n" : `${power(x)} log n`), answer = which === 2 ? logs(c) : power(Math.max(at, c));
    const options = [...new Set([power(at), power(c), logs(c), logs(at), power(Math.max(at, c) + 1), power(c + 2)])].slice(0, 5);
    if (!options.includes(answer) || options.length < 4) return null;
    return {
      question: `$$T(n) = ${a === 1 ? "" : a}\\,T(n/${b}) + ${c === 0 ? "1" : tex(c)}$$\n\nHow fast does $T(n)$ grow?`,
      asks: [
        { label: `log of ${a} to the base ${b}`, kind: "number", answer: at, decimals: whole ? undefined : 2, slips: [[a / b, `How often must ${b} be multiplied with itself to get ${a}?`]] },
        { label: "T(n) grows like", kind: "choice", options: luck.shuffle(options).map((o) => `Θ(${o})`), answer: `Θ(${answer})`, slips: which === 2 ? [[`Θ(${power(c)})`, "Both sides are equally strong, so every level costs the same. There are log n levels."]] : [[`Θ(${power(Math.min(at, c))})`, "That is the weaker of the two. The stronger one decides."], [`Θ(${logs(c)})`, "The extra log only comes when both are equally strong."], [`Θ(${logs(at)})`, "The extra log only comes when both are equally strong."]] },
      ],
      idea: `Compare $n^{\\log_b a}$, the number of leaves, with the work at the root. The stronger one wins. If they are equal, multiply by $\\log n$.`,
      steps: [
        { title: "Read it", explain: `$a = ${a}$ calls, each on $1/${b}$ of the input ($b = ${b}$), and $f(n) = ${tex(c)}$ for the rest.` },
        { title: "Number of leaves", explain: `$\\log_{${b}} ${a} = ${Number(at.toFixed(3))}$, so there are $${tex(at)}$ leaves.` },
        { title: "Compare", explain: which === 2 ? `$${tex(at)}$ and $f(n) = ${tex(c)}$ are equally strong, so each of the $\\log n$ levels costs the same: **Θ(${answer})**.` : which === 1 ? `$${tex(at)}$ grows faster than $f(n) = ${tex(c)}$, so the leaves decide: **Θ(${answer})**.` : `$f(n) = ${tex(c)}$ grows faster than $${tex(at)}$, so the root decides: **Θ(${answer})**.` },
      ],
    };
  },
};

const search: Drill = {
  id: "binary-search-trees",
  course,
  title: "Binary search trees",
  about: "Insert keys, then height, order and comparisons",
  make(luck, level) {
    const keys = luck.different([6, 8, 10][level - 1], 1, 70);
    interface Bst { key: number; left?: Bst; right?: Bst }
    const root: Bst = { key: keys[0] }, where = new Map([[keys[0], [keys[0]]]]);
    for (const k of keys.slice(1)) for (let at = root, way = [root.key]; ; ) {
      const side = k < at.key ? "left" : "right", next = at[side];
      if (next) {
        at = next;
        way = [...way, at.key];
        continue;
      }
      at[side] = { key: k };
      where.set(k, [...way, k]);
      break;
    }
    const depth = (k: number) => where.get(k)!.length, h = Math.max(...keys.map(depth)), deep = keys.filter((k) => depth(k) === h).at(-1)!, pre = (t?: Bst): number[] => (t ? [t.key, ...pre(t.left), ...pre(t.right)] : []);
    if (h < 3 || h > 6) return null;
    const asks: Ask[] = [
      { label: "Levels of the tree", kind: "number", answer: h, slips: [[h - 1, "That counts the steps down. The root is a level too."]] },
      { label: `Keys compared when searching for ${deep}`, kind: "number", answer: h },
      { label: "Its preorder", kind: "text", answer: pre(root).join(", "), form: keys.map((_, i) => i + 1).join(", "), compare: "list", slips: [[[...keys].sort((a, b) => a - b).join(", "), "That is the inorder, which is always sorted. Preorder: root, left side, right side."]] },
    ];
    const avg: Ask = { label: "Average number of comparisons for a key that is there", kind: "number", answer: mean(keys.map(depth)), decimals: 2 };
    return {
      question: `The keys **${keys.join(", ")}** are put into an empty binary search tree, in this order.`,
      asks: level === 1 ? [asks[0], asks[2]] : level === 2 ? [asks[0], asks[1], asks[2]] : [asks[0], asks[2], avg],
      idea: "Smaller goes left, larger goes right, until there is a free place. So the order in which keys come decides the shape.",
      steps: [
        { title: "Put the keys in", explain: table(["Key", "Way down", "Level"], keys.map((k) => [k, where.get(k)!.join(" → "), depth(k)])) },
        { title: "Levels", explain: `The deepest key is ${deep}, on level ${h}. Finding it takes ${h} comparisons.` },
        { title: "Preorder", explain: `The root, then the left side, then the right side: **${pre(root).join(", ")}**.` },
        ...(level === 3 ? [{ title: "Average", explain: `$(${keys.map(depth).join(" + ")}) / ${keys.length} = ${mean(keys.map(depth)).toFixed(2)}$.` } as Step] : []),
      ],
    };
  },
};

export const DSA = [hashing, heaps, traversals, search, spanning, words, sack, master];
