import { z } from "zod";
import { pca, repair } from "./pca";
import { availability, capacity } from "./systems";

/**
 * Textbook algorithms, run by code. A model on the student's computer knows
 * how Dijkstra works and still slips in the fourth row of the table. So it only
 * reads the input out of the question; the trace and the answer come from here.
 */

export interface Trace {
  concept: string;
  /** What was read from the question, so that a misreading can be seen. */
  givens: { symbol: string; value: string; meaning: string }[];
  steps: { title: string; explain: string }[];
  answer: string;
  /** The input is in the question word for word. */
  sure: boolean;
}

export interface Algorithm<T = unknown> {
  name: string;
  schema: z.ZodType<T>;
  /** The input, when the question is laid out so plainly that no model is needed to read it. */
  read?(problem: string): T | null;
  /** Null when the input does not make sense for it. */
  run(input: T, problem: string): Trace | null;
}

const table = (head: string[], rows: (string | number)[][]) => [`| ${head.join(" | ")} |`, `|${head.map(() => "---").join("|")}|`, ...rows.map((r) => `| ${r.join(" | ")} |`)].join("\n");
const escape = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const round = (x: number) => String(Number(x.toFixed(3)));
const numbersOf = (t: string) => (t.replace(/(\d),(?=\d{3}(?!\d))/g, "$1").match(/\d+(?:\.\d+)?/g) ?? []).map(Number);
const allGiven = (values: number[], problem: string) => {
  const known = new Set(numbersOf(problem));
  return values.every((v) => known.has(v));
};

/** Numbers in what a model read that the question does not have. 0 and 1 stand for "none" and "each". */
export function inventedNumbers(input: unknown, problem: string): number[] {
  const text = problem.replace(/[−–](?=\s*\d)/g, "-").replace(/(\d),(?=\d{3}(?!\d))/g, "$1");
  const known = new Set(numbersOf(text));
  const negative = new Set((text.match(/(?<![\w)\]]\s*)-\s*\d+(?:\.\d+)?/g) ?? []).map((n) => Number(n.replace(/\s/g, ""))));
  const all = (v: unknown): number[] => (typeof v === "number" ? [v] : v && typeof v === "object" ? Object.values(v).flatMap(all) : []);
  const words: Record<string, number> = { two: 2, three: 3, four: 4, five: 5, six: 6, eight: 8, ten: 10 };
  for (const [w, n] of Object.entries(words)) if (new RegExp(`\\b${w}\\b`, "i").test(text)) known.add(n);
  return [...new Set(all(input))].filter((n) => n !== 0 && n !== 1 && (n < 0 ? !negative.has(n) : !known.has(n)));
}

/* ---------- shortest paths ---------- */

const Graph = z.object({
  directed: z.boolean().describe("true only when the question says directed, or draws arrows"),
  edges: z.array(z.object({ from: z.string(), to: z.string(), weight: z.number() })).min(1).max(80).describe("Every edge of the question, once"),
  source: z.string().describe("The node to start from"),
  target: z.string().describe("The node whose path is asked for. Empty when all are"),
});

const dijkstra: Algorithm<z.infer<typeof Graph>> = {
  name: "Dijkstra's algorithm",
  schema: Graph,
  run({ directed, edges, source, target }, problem) {
    if (edges.some((e) => e.weight < 0)) return null;
    const nodes = [...new Set([source, ...edges.flatMap((e) => [e.from, e.to])])];
    if (nodes.length > 20 || (target && !nodes.includes(target)) || !edges.some((e) => e.from === source || e.to === source)) return null;
    const next = (u: string) => edges.flatMap((e) => (e.from === u ? [{ to: e.to, w: e.weight }] : !directed && e.to === u ? [{ to: e.from, w: e.weight }] : []));
    const dist = new Map<string, number>([[source, 0]]);
    const from = new Map<string, string>();
    const done: string[] = [];
    const rows: string[][] = [];
    for (;;) {
      const open = nodes.filter((n) => dist.has(n) && !done.includes(n));
      if (!open.length) break;
      const u = open.reduce((a, b) => (dist.get(b)! < dist.get(a)! ? b : a));
      done.push(u);
      const better: string[] = [];
      for (const { to, w } of next(u)) {
        const d = dist.get(u)! + w;
        if (done.includes(to) || d >= (dist.get(to) ?? Infinity)) continue;
        better.push(`${to}: ${round(dist.get(u)!)} + ${w} = ${round(d)}`);
        dist.set(to, d);
        from.set(to, u);
      }
      rows.push([u, ...nodes.map((n) => (dist.has(n) ? `${round(dist.get(n)!)}${from.has(n) ? ` (${from.get(n)})` : ""}` : "∞")), better.join(", ") || "nothing gets shorter"]);
    }
    const path = (n: string): string[] => (from.has(n) ? [...path(from.get(n)!), n] : [n]);
    const reached = nodes.filter((n) => dist.has(n));
    const said = (e: z.infer<typeof Graph>["edges"][number]) => {
      const [a, b, w] = [escape(e.from), escape(e.to), escape(String(e.weight))];
      return new RegExp(`(?:${a}[^\\w]{0,8}(?:to\\s+)?${b}${directed ? "" : `|${b}[^\\w]{0,8}(?:to\\s+)?${a}`})[^\\d]{0,12}${w}(?!\\d|\\.\\d)`, "i").test(problem);
    };
    return {
      concept: "Always settle the unsettled node with the smallest distance. With no negative weights, nothing found later can make it shorter.",
      givens: [
        { symbol: "edges", value: edges.map((e) => `${e.from}${directed ? "→" : "–"}${e.to} ${e.weight}`).join(", "), meaning: directed ? "directed" : "undirected" },
        { symbol: "start", value: source, meaning: "" },
      ],
      steps: [
        { title: "Set up", explain: `${source} starts at 0 and every other node at ∞. In each round, settle the nearest unsettled node, then see whether going through it is shorter for its neighbours.` },
        { title: "Fill in the table, one settled node per row", explain: `The letter in brackets is the node before it on the best path so far.\n\n${table(["Settle", ...nodes, "What got shorter"], rows)}` },
        { title: "Read the paths backwards", explain: `Follow the letters in brackets back to ${source}.\n\n${table(["Node", "Distance", "Path"], reached.map((n) => [n, round(dist.get(n)!), path(n).join(" → ")]))}` },
      ],
      answer: `${target && dist.has(target) ? `The shortest path to ${target} is **${path(target).join(" → ")}** with length **${round(dist.get(target)!)}**. ` : target ? `${target} cannot be reached from ${source}. ` : ""}Distances from ${source}: ${nodes.map((n) => `${n} = ${dist.has(n) ? round(dist.get(n)!) : "∞"}`).join(", ")}.`,
      sure: edges.every(said),
    };
  },
};

/* ---------- page replacement ---------- */

const Paging = z.object({
  policy: z.enum(["LRU", "FIFO", "OPT"]),
  frames: z.number().int().min(1).max(10),
  references: z.array(z.number().int()).min(1).max(60).describe("The page reference string, complete and in order"),
});

const paging: Algorithm<z.infer<typeof Paging>> = {
  name: "page replacement",
  schema: Paging,
  run({ policy, frames, references }, problem) {
    const held: number[] = [];
    const since = new Map<number, number>();
    let faults = 0;
    const rows = references.map((page, i) => {
      if (held.includes(page)) {
        if (policy === "LRU") since.set(page, i);
        return [page, ...Array.from({ length: frames }, (_, k) => held[k] ?? ""), "hit"];
      }
      faults++;
      let out = "";
      if (held.length < frames) held.push(page);
      else {
        const soon = (p: number) => {
          const k = references.indexOf(p, i + 1);
          return k < 0 ? Infinity : k;
        };
        const victim = held.reduce((a, b) => (policy === "OPT" ? soon(b) > soon(a) : since.get(b)! < since.get(a)!) ? b : a);
        out = String(victim);
        held[held.indexOf(victim)] = page;
      }
      since.set(page, i);
      return [page, ...Array.from({ length: frames }, (_, k) => held[k] ?? ""), `**fault**${out ? `, ${page} replaces ${out}` : ""}, ${faults} fault${faults > 1 ? "s" : ""} so far`];
    });
    const why = { LRU: "the page that has not been used for the longest time", FIFO: "the page that came in first, however often it was used", OPT: "the page that is needed again last, or never" }[policy];
    return {
      concept: `On a fault with all frames full, ${policy} throws out ${why}.`,
      givens: [
        { symbol: "references", value: references.join(", "), meaning: `${references.length} references` },
        { symbol: "frames", value: String(frames), meaning: policy },
      ],
      steps: [
        { title: "The rule", explain: `Every page that is not in a frame is a fault, the first ${frames} included. When the frames are full, ${policy} replaces ${why}.` },
        { title: "Go through the references", explain: table(["Page", ...Array.from({ length: frames }, (_, k) => `Frame ${k + 1}`), "What happens"], rows) },
        { title: "Count", explain: `${references.length} references, ${faults} faults and ${references.length - faults} hits. The fault rate is ${faults}/${references.length} = ${round((100 * faults) / references.length)} %.` },
      ],
      answer: `**${faults} page faults** and ${references.length - faults} hits with ${policy} and ${frames} frames.`,
      sure: problem.replace(/\D+/g, " ").includes(references.join(" ")) && allGiven([frames], problem) && new RegExp({ LRU: "LRU|least recently", FIFO: "FIFO|first[- ]in", OPT: "optimal|\\bOPT\\b|belady" }[policy], "i").test(problem),
    };
  },
};

/* ---------- processor scheduling ---------- */

const Scheduling = z.object({
  policy: z.enum(["FCFS", "SJF", "SRTF", "RR", "PRIORITY"]).describe("SJF does not interrupt, SRTF does. RR is round robin. PRIORITY without interrupting"),
  quantum: z.number().describe("Time slice of round robin, otherwise 0"),
  lowIsUrgent: z.boolean().describe("For PRIORITY: true when the smallest number is the most urgent, as usual"),
  processes: z.array(z.object({ name: z.string(), arrival: z.number().describe("0 when the question gives none"), burst: z.number(), priority: z.number().describe("0 when there is none") })).min(1).max(12),
});

const scheduling: Algorithm<z.infer<typeof Scheduling>> = {
  name: "processor scheduling",
  schema: Scheduling,
  run({ policy, quantum, lowIsUrgent, processes }, problem) {
    if (processes.some((p) => p.burst <= 0 || p.arrival < 0) || (policy === "RR" && quantum <= 0) || processes.reduce((s, p) => s + p.burst, 0) / (policy === "RR" ? quantum : 1) > 400) return null;
    const left = processes.map((p) => p.burst);
    const end = processes.map(() => 0);
    const bars: { who: number; from: number; to: number }[] = [];
    const order = processes.map((_, i) => i).sort((a, b) => processes[a].arrival - processes[b].arrival || a - b);
    let t = 0;
    const work = (i: number, time: number) => {
      const last = bars.at(-1);
      if (last && last.who === i && last.to === t && policy !== "RR") last.to = t + time;
      else bars.push({ who: i, from: t, to: t + time });
      t += time;
      left[i] = Math.max(0, left[i] - time);
      if (left[i] < 1e-9) {
        left[i] = 0;
        end[i] = t;
      }
    };
    if (policy === "RR") {
      const queue: number[] = [];
      let k = 0;
      const arrive = () => {
        while (k < order.length && processes[order[k]].arrival <= t) queue.push(order[k++]);
      };
      while (left.some((x) => x > 0)) {
        arrive();
        if (!queue.length) {
          t = processes[order[k]].arrival;
          continue;
        }
        const i = queue.shift()!;
        work(i, Math.min(quantum, left[i]));
        // Those who arrived meanwhile are ahead of the one that was interrupted.
        arrive();
        if (left[i] > 0) queue.push(i);
      }
    } else
      while (left.some((x) => x > 0)) {
        const ready = order.filter((i) => left[i] > 0 && processes[i].arrival <= t);
        const later = order.filter((i) => left[i] > 0 && processes[i].arrival > t).map((i) => processes[i].arrival);
        if (!ready.length) {
          t = Math.min(...later);
          continue;
        }
        const rank = (i: number) => (policy === "FCFS" ? 0 : policy === "PRIORITY" ? (lowIsUrgent ? 1 : -1) * processes[i].priority : left[i]);
        const i = ready.reduce((a, b) => (rank(b) < rank(a) ? b : a));
        work(i, policy === "SRTF" ? Math.min(left[i], ...later.map((x) => x - t)) : left[i]);
      }
    const turn = processes.map((p, i) => end[i] - p.arrival);
    const wait = processes.map((p, i) => turn[i] - p.burst);
    const mean = (xs: number[]) => round(xs.reduce((a, b) => a + b, 0) / xs.length);
    const label = { FCFS: "first come, first served", SJF: "shortest job first", SRTF: "shortest remaining time first", RR: `round robin with quantum ${quantum}`, PRIORITY: "priority scheduling" }[policy];
    return {
      concept: { FCFS: "Run the processes in the order they arrive, each to its end.", SJF: "Whenever the processor is free, run the shortest job that has arrived, to its end.", SRTF: "At every arrival, switch to the job with the least time left.", RR: "Everyone gets one time slice in turn. What is not finished goes to the back of the queue.", PRIORITY: "Whenever the processor is free, run the most urgent process that has arrived." }[policy],
      givens: processes.map((p) => ({ symbol: p.name, value: `burst ${p.burst}`, meaning: `arrives at ${p.arrival}${policy === "PRIORITY" ? `, priority ${p.priority}` : ""}` })),
      steps: [
        { title: "Draw the timeline", explain: `With ${label}${policy === "RR" ? " (a process that arrives just as another is interrupted joins the queue first)" : ""}:\n\n${table(["From", "To", "Runs"], bars.map((b) => [round(b.from), round(b.to), processes[b.who].name]))}` },
        { title: "Turnaround and waiting time", explain: `Turnaround is completion minus arrival. Waiting is turnaround minus burst.\n\n${table(["Process", "Arrival", "Burst", "Completion", "Turnaround", "Waiting"], processes.map((p, i) => [p.name, p.arrival, p.burst, round(end[i]), round(turn[i]), round(wait[i])]))}` },
        { title: "Averages", explain: `Waiting: (${wait.map(round).join(" + ")}) / ${wait.length} = ${mean(wait)}. Turnaround: (${turn.map(round).join(" + ")}) / ${turn.length} = ${mean(turn)}.` },
      ],
      answer: `Completion times: ${processes.map((p, i) => `${p.name} = ${round(end[i])}`).join(", ")}. **Average waiting time ${mean(wait)}**, average turnaround time ${mean(turn)}.`,
      sure: allGiven([...processes.flatMap((p) => [p.burst, ...(p.arrival ? [p.arrival] : [])]), ...(policy === "RR" ? [quantum] : [])], problem) && processes.every((p) => problem.includes(p.name)),
    };
  },
};

/* ---------- two words, letter by letter ---------- */

const Words = z.object({ a: z.string().min(1).max(24).describe("The first word or sequence, exactly as written"), b: z.string().min(1).max(24).describe("The second one") });

const wordTable = (kind: "edit" | "lcs"): Algorithm<z.infer<typeof Words>> => ({
  name: kind === "edit" ? "edit distance" : "longest common subsequence",
  schema: Words,
  run({ a, b }, problem) {
    const d = Array.from({ length: a.length + 1 }, (_, i) => Array.from({ length: b.length + 1 }, (_, j) => (kind === "edit" ? (i === 0 ? j : j === 0 ? i : 0) : 0)));
    const same = (i: number, j: number) => a[i - 1] === b[j - 1];
    for (let i = 1; i <= a.length; i++)
      for (let j = 1; j <= b.length; j++) d[i][j] = kind === "edit" ? Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (same(i, j) ? 0 : 1)) : same(i, j) ? d[i - 1][j - 1] + 1 : Math.max(d[i - 1][j], d[i][j - 1]);
    const moves: string[] = [];
    let common = "";
    for (let i = a.length, j = b.length; i > 0 || j > 0; ) {
      if (i > 0 && j > 0 && same(i, j) && d[i][j] === d[i - 1][j - 1] + (kind === "edit" ? 0 : 1)) {
        common = a[i - 1] + common;
        i--;
        j--;
      } else if (kind === "lcs") {
        if (j === 0 || (i > 0 && d[i - 1][j] >= d[i][j - 1])) i--;
        else j--;
      } else if (i > 0 && j > 0 && d[i][j] === d[i - 1][j - 1] + 1) {
        moves.unshift(`replace ${a[i - 1]} by ${b[j - 1]}`);
        i--;
        j--;
      } else if (i > 0 && d[i][j] === d[i - 1][j] + 1) moves.unshift(`delete ${a[--i]}`);
      else moves.unshift(`insert ${b[--j]}`);
    }
    const best = d[a.length][b.length];
    const grid = table(["", "–", ...b], d.map((row, i) => [i ? `**${a[i - 1]}**` : "–", ...row]));
    return {
      concept: kind === "edit" ? "Solve it for every pair of beginnings: the last letters either match, or one edit deals with them." : "Solve it for every pair of beginnings: equal last letters extend the best one, otherwise drop one of them.",
      givens: [
        { symbol: "first", value: a, meaning: `${a.length} letters` },
        { symbol: "second", value: b, meaning: `${b.length} letters` },
      ],
      steps: [
        {
          title: "The rule for one cell",
          explain:
            kind === "edit"
              ? "$D(i, j)$ is the distance between the first $i$ letters of one word and the first $j$ of the other. Equal letters: $D(i, j) = D(i-1, j-1)$. Otherwise $D(i, j) = 1 + \\min(D(i-1, j), D(i, j-1), D(i-1, j-1))$, for delete, insert and replace. The first row and column count up, because only inserting or deleting is left."
              : "$L(i, j)$ is the length for the first $i$ letters of one and the first $j$ of the other. Equal letters: $L(i, j) = L(i-1, j-1) + 1$. Otherwise $L(i, j) = \\max(L(i-1, j), L(i, j-1))$. The first row and column are 0.",
        },
        { title: "Fill in the table", explain: grid },
        { title: "Walk back from the last cell", explain: kind === "edit" ? `The bottom right cell is ${best}. Going back along the cells it came from gives one way to do it: ${moves.join(", ") || "nothing to change"}.` : `The bottom right cell is ${best}. Collecting the letters where the walk back goes diagonally gives ${common || "nothing"}. Another one of the same length may exist.` },
      ],
      answer: kind === "edit" ? `The edit distance is **${best}**: ${moves.join(", ") || "the words are equal"}.` : `The longest common subsequence has length **${best}**, for example **${common || "the empty one"}**.`,
      sure: problem.includes(a) && problem.includes(b) && !(kind === "edit" && /cost(?:s|ing)?\s+(?:of\s+)?(?:[02-9]|1\d|two|three)/i.test(problem)),
    };
  },
});

/* ---------- knapsack ---------- */

const Sack = z.object({ capacity: z.number().int().min(1).max(60), items: z.array(z.object({ weight: z.number().int().min(1), value: z.number() })).min(1).max(12).describe("In the order of the question") });

const knapsack: Algorithm<z.infer<typeof Sack>> = {
  name: "the 0/1 knapsack",
  schema: Sack,
  run({ capacity, items }, problem) {
    const best = [Array.from({ length: capacity + 1 }, () => 0)];
    for (const { weight, value } of items) {
      const above = best.at(-1)!;
      best.push(above.map((v, c) => (c >= weight ? Math.max(v, above[c - weight] + value) : v)));
    }
    const taken: number[] = [];
    for (let i = items.length, c = capacity; i > 0; i--)
      if (best[i][c] !== best[i - 1][c]) {
        taken.unshift(i);
        c -= items[i - 1].weight;
      }
    const total = best.at(-1)![capacity];
    const wide = capacity <= 15;
    return {
      concept: "For each item and each capacity, take the better of leaving it out and putting it in.",
      givens: [{ symbol: "capacity", value: String(capacity), meaning: "" }, ...items.map((x, i) => ({ symbol: `item ${i + 1}`, value: `weight ${x.weight}, value ${x.value}`, meaning: "" }))],
      steps: [
        { title: "The rule for one cell", explain: "$V(i, c)$ is the best value from the first $i$ items with room for $c$. If item $i$ does not fit, $V(i, c) = V(i-1, c)$. If it does, $V(i, c) = \\max(V(i-1, c),\\ V(i-1, c - w_i) + v_i)$." },
        ...(wide ? [{ title: "Fill in the table", explain: table(["Items", ...best[0].map((_, c) => String(c))], best.map((row, i) => [i ? `+ ${i} (w ${items[i - 1].weight}, v ${items[i - 1].value})` : "none", ...row])) }] : [{ title: "Fill in the last column", explain: table(["Items", `Best value for ${capacity}`], best.map((row, i) => [i ? `first ${i}` : "none", row[capacity]])) }]),
        { title: "Find the items", explain: `Start at the last cell, ${total}. Whenever a cell differs from the one above, that item was taken: ${taken.map((i) => `item ${i} (weight ${items[i - 1].weight}, value ${items[i - 1].value})`).join(", ") || "none"}.` },
      ],
      answer: `The best value is **${total}**, with ${taken.map((i) => `item ${i} (weight ${items[i - 1].weight}, value ${items[i - 1].value})`).join(" and ") || "no items"}. They weigh ${taken.reduce((s, i) => s + items[i - 1].weight, 0)} of ${capacity}.`,
      sure: allGiven([capacity, ...items.flatMap((x) => [x.weight, x.value])], problem),
    };
  },
};

/* ---------- functional dependencies ---------- */

const Relation = z.object({
  attributes: z.array(z.string()).min(1).max(10).describe("Every attribute of the relation"),
  dependencies: z.array(z.object({ left: z.array(z.string()).min(1), right: z.array(z.string()).min(1) })).min(1).max(15).describe("BC -> E is left [B, C], right [E]"),
});

const keys: Algorithm<z.infer<typeof Relation>> = {
  name: "candidate keys and normal forms",
  schema: Relation,
  run({ attributes, dependencies }, problem) {
    const all = [...new Set(attributes)];
    if (dependencies.some((d) => [...d.left, ...d.right].some((x) => !all.includes(x)))) return null;
    const closure = (start: string[]) => {
      const got = new Set(start);
      for (let size = -1; size !== got.size; ) {
        size = got.size;
        for (const d of dependencies) if (d.left.every((x) => got.has(x))) d.right.forEach((x) => got.add(x));
      }
      return got;
    };
    const put = (xs: string[]) => (all.every((x) => x.length === 1) ? xs.join("") : `{${xs.join(", ")}}`);
    const sets = Array.from({ length: 2 ** all.length - 1 }, (_, m) => all.filter((_, i) => ((m + 1) >> i) & 1)).sort((a, b) => a.length - b.length);
    const found: string[][] = [];
    for (const s of sets) if (!found.some((k) => k.every((x) => s.includes(x))) && closure(s).size === all.length) found.push(s);
    const prime = new Set(found.flat());
    const must = all.filter((x) => !dependencies.some((d) => d.right.includes(x) && !d.left.includes(x)));
    const superkey = (xs: string[]) => closure(xs).size === all.length;
    const fds = dependencies.flatMap((d) => d.right.filter((r) => !d.left.includes(r)).map((r) => ({ left: d.left, right: r })));
    const say = (f: { left: string[]; right: string }) => `${put(f.left)} → ${f.right}`;
    // From the closures, not from the list: a dependency that only follows counts too.
    const inPart = found.flatMap((k) => sets.filter((s) => s.length < k.length && s.every((x) => k.includes(x))).flatMap((s) => [...closure(s)].filter((x) => !s.includes(x) && !prime.has(x)).map((right) => ({ left: s, right }))));
    const not3 = fds.filter((f) => !superkey(f.left) && !prime.has(f.right));
    const notBc = fds.filter((f) => !superkey(f.left));
    const form = inPart.length ? "1NF" : not3.length ? "2NF" : notBc.length ? "3NF" : "BCNF";
    const why = inPart.length ? `${say(inPart[0])} depends on only part of a key, so it is not in 2NF` : not3.length ? `${say(not3[0])}: the left side is no superkey and ${not3[0].right} is in no key, so it is not in 3NF` : notBc.length ? `${say(notBc[0])}: the left side is no superkey, so it is not in BCNF. But every attribute on a right side like that belongs to a key, which 3NF allows` : "the left side of every dependency is a superkey";
    return {
      concept: "A key determines every attribute, and nothing can be left out of it. Attributes that no dependency produces have to be in every key.",
      givens: [
        { symbol: "R", value: all.join(", "), meaning: "attributes" },
        { symbol: "F", value: dependencies.map((d) => `${put(d.left)} → ${put(d.right)}`).join(", "), meaning: "dependencies" },
      ],
      steps: [
        { title: "What must be in every key", explain: must.length ? `${must.join(", ")} ${must.length > 1 ? "are" : "is"} on no right side, so nothing else gives ${must.length > 1 ? "them" : "it"}: every key contains ${put(must)}. On its own, ${put(must)}⁺ = ${put([...closure(must)].sort())}${superkey(must) ? ", which is everything" : ", which is not everything"}.` : "Every attribute is on some right side, so no attribute is in every key for sure. Try the small sets first." },
        { title: "Closures of the keys", explain: `These determine everything, and no smaller part of them does.\n\n${table(["Set", "Closure"], found.map((k) => [put(k), `${put([...closure(k)].sort())} = all`]))}` },
        { title: "Attributes in keys", explain: `In some key: ${[...prime].sort().join(", ")}. In none: ${all.filter((x) => !prime.has(x)).join(", ") || "no attribute"}.` },
        { title: "Normal form", explain: `The highest is ${form}, because ${why}.` },
      ],
      answer: `Candidate keys: **${found.map(put).join(", ")}**. Highest normal form: **${form}**, because ${why}.`,
      sure: dependencies.every((d) => new RegExp(`${d.left.map(escape).join("[\\s,]*")}\\s*\\}?\\s*(?:->|→|-->|\\\\to|\\\\rightarrow)\\s*\\{?\\s*${d.right.map(escape).join("[\\s,]*")}`).test(problem)),
    };
  },
};

/* ---------- CRC ---------- */

const Crc = z.object({ data: z.string().regex(/^[01]+$/).max(64).describe("The data bits"), generator: z.string().regex(/^1[01]+$/).max(33).describe("The generator as bits: x^4 + x + 1 is 10011") });

const crc: Algorithm<z.infer<typeof Crc>> = {
  name: "the CRC",
  schema: Crc,
  run({ data, generator }, problem) {
    const r = generator.length - 1;
    const bits = [...data, ..."0".repeat(r)].map(Number);
    const g = [...generator].map(Number);
    const lines = [bits.join("")];
    for (let i = 0; i < data.length; i++) {
      if (!bits[i]) continue;
      g.forEach((b, k) => (bits[i + k] ^= b));
      lines.push(`${" ".repeat(i)}${generator}`, bits.join(""));
    }
    const rest = bits.slice(-r).join("");
    const powers = [...generator].flatMap((b, i) => (b === "1" ? [r - i] : [])).map((p) => (p === 0 ? "1" : p === 1 ? "x" : `x^${p}`)).join("\\s*\\+\\s*").replace(/\^/g, "\\^\\{?");
    return {
      concept: "Divide by the generator without carries: subtracting is XOR. The remainder is the check.",
      givens: [
        { symbol: "data", value: data, meaning: `${data.length} bits` },
        { symbol: "generator", value: generator, meaning: `degree ${r}` },
      ],
      steps: [
        { title: "Append zeros", explain: `The generator has ${generator.length} bits, so the check has ${r}. Append ${r} zeros to the data: \`${data}${"0".repeat(r)}\`.` },
        { title: "Divide with XOR", explain: `Put the generator under the first 1 that is left, XOR, and go on until only the last ${r} bits remain.\n\n\`\`\`\n${lines.join("\n")}\n\`\`\`` },
        { title: "Send the data with the remainder", explain: `The remainder is \`${rest}\`. It takes the place of the zeros: \`${data}${rest}\`. The receiver divides that by the generator and gets 0 when nothing went wrong.` },
      ],
      answer: `The CRC bits are **${rest}** and the transmitted frame is **${data}${rest}**.`,
      sure: problem.includes(data) && (problem.includes(generator) || new RegExp(powers).test(problem)),
    };
  },
};

/* ---------- subnets ---------- */

const Vlsm = z.object({ network: z.string().regex(/^\d{1,3}(?:\.\d{1,3}){3}\/\d{1,2}$/).describe("The address block, e.g. 10.0.0.0/22"), hosts: z.array(z.object({ name: z.string().describe("Name of the subnet, empty if it has none"), hosts: z.number().int().min(1) })).min(1).max(16) });

const vlsm: Algorithm<z.infer<typeof Vlsm>> = {
  name: "VLSM subnetting",
  schema: Vlsm,
  run({ network, hosts }, problem) {
    const [ip, length] = network.split("/");
    const parts = ip.split(".").map(Number);
    if (parts.some((p) => p > 255) || Number(length) > 30) return null;
    const show = (n: number) => [24, 16, 8, 0].map((s) => Math.floor(n / 2 ** s) % 256).join(".");
    const size = 2 ** (32 - Number(length));
    const whole = parts.reduce((s, p) => s * 256 + p, 0);
    const start = whole - (whole % size);
    let at = start;
    const rows = [...hosts].sort((a, b) => b.hosts - a.hosts).map((h) => {
      const bits = Math.max(2, Math.ceil(Math.log2(h.hosts + 2)));
      const block = 2 ** bits;
      const row = { ...h, bits, block, net: at, prefix: 32 - bits };
      at += block;
      return row;
    });
    if (at > start + size) return null;
    return {
      concept: "Give the largest subnet its block first. Each block is a power of two with room for the hosts, the network address and the broadcast address.",
      givens: [
        { symbol: "block", value: network, meaning: `${size} addresses` },
        { symbol: "hosts", value: hosts.map((h) => h.hosts).join(", "), meaning: "" },
      ],
      steps: [
        { title: "Size each subnet", explain: `A subnet with $h$ host bits has $2^h - 2$ usable addresses. Take the smallest $h$ that is enough.\n\n${table(["Hosts", "Host bits", "Usable", "Prefix", "Mask"], rows.map((r) => [r.hosts, r.bits, r.block - 2, `/${r.prefix}`, show(2 ** 32 - r.block)]))}` },
        { title: "Place them, largest first", explain: `Start at ${show(start)}. Each subnet begins where the one before ended. Largest first, every block starts at a multiple of its own size.\n\n${table(["Hosts", "Network", "First host", "Last host", "Broadcast"], rows.map((r) => [`${r.name ? `${r.name}: ` : ""}${r.hosts}`, `${show(r.net)}/${r.prefix}`, show(r.net + 1), show(r.net + r.block - 2), show(r.net + r.block - 1)]))}` },
        { title: "What is left", explain: at === start + size ? "The block is used up completely." : `Free from ${show(at)} to ${show(start + size - 1)}: ${start + size - at} addresses.` },
      ],
      answer: rows.map((r) => `${r.name ? `${r.name} (${r.hosts} hosts)` : `${r.hosts} hosts`}: **${show(r.net)}/${r.prefix}**`).join(", ") + ".",
      sure: problem.includes(network) && allGiven(hosts.map((h) => h.hosts), problem),
    };
  },
};

/* ---------- TCP congestion control ---------- */

const Tcp = z.object({
  variant: z.enum(["Reno", "Tahoe"]),
  cwnd: z.number().min(1).max(1000).describe("The window in the first round, in MSS"),
  ssthresh: z.number().min(1).max(100_000).describe("The first slow start threshold, in MSS"),
  rounds: z.number().int().min(2).max(40).describe("The last round asked for"),
  losses: z.array(z.object({ round: z.number().int().min(1), kind: z.enum(["three duplicate ACKs", "timeout"]) })).max(10),
});

const tcp: Algorithm<z.infer<typeof Tcp>> = {
  name: "TCP congestion control, round by round,",
  schema: Tcp,
  run({ variant, cwnd, ssthresh, rounds, losses }, problem) {
    const lost = new Map(losses.map((l) => [l.round, l.kind]));
    if (lost.size !== losses.length || losses.some((l) => l.round > rounds)) return null;
    let [w, limit] = [cwnd, ssthresh];
    const sizes: number[] = [];
    const rows: (string | number)[][] = [];
    for (let r = 1; r <= rounds; r++) {
      sizes.push(w);
      const event = lost.get(r);
      const phase = w < limit ? "slow start" : "congestion avoidance";
      const row = [r, round(w), round(limit), phase];
      if (event) {
        limit = Math.max(2, Math.floor(w / 2));
        w = event === "timeout" || variant === "Tahoe" ? 1 : limit;
        rows.push([...row, `${event}: ssthresh = ${round(limit)}, cwnd = ${round(w)}`]);
      } else {
        w = w < limit ? Math.min(2 * w, limit) : w + 1;
        rows.push([...row, ""]);
      }
    }
    const said = (l: (typeof losses)[number]) => {
      const kind = l.kind === "timeout" ? "time-?\\s?out" : "dup\\w*";
      return new RegExp(`${kind}[^.;]{0,60}?(?<!\\d)${l.round}(?!\\d)|(?<!\\d)${l.round}(?!\\d)[^.;\\d]{0,60}${kind}`, "i").test(problem);
    };
    return {
      concept: "Below ssthresh the window doubles every round. From there on it grows by 1. A loss halves the threshold.",
      givens: [
        { symbol: "cwnd", value: `${cwnd} MSS`, meaning: "in round 1" },
        { symbol: "ssthresh", value: `${ssthresh} MSS`, meaning: "at the start" },
        { symbol: "losses", value: losses.map((l) => `${l.kind} in round ${l.round}`).join(", ") || "none", meaning: `TCP ${variant}` },
      ],
      steps: [
        { title: "The rules", explain: `- **Slow start**, while cwnd < ssthresh: cwnd doubles each round, up to ssthresh.\n- **Congestion avoidance**: cwnd grows by 1 MSS each round.\n- **Three duplicate ACKs**: ssthresh = cwnd / 2, and ${variant === "Reno" ? "Reno goes on from cwnd = ssthresh (fast recovery)" : "Tahoe starts again from cwnd = 1"}.\n- **Timeout**: ssthresh = cwnd / 2, and cwnd starts again from 1.` },
        { title: "Go through the rounds", explain: table(["Round", "cwnd", "ssthresh", "Phase", "Loss in this round"], rows) },
      ],
      answer: `cwnd in rounds 1 to ${rounds}: **${sizes.map(round).join(", ")}** (MSS).`,
      sure: new RegExp(variant, "i").test(problem) && allGiven([cwnd, ssthresh, rounds], problem) && losses.every(said) && losses.length === (problem.match(/time-?\s?outs?\b|dup\w*\s+ack/gi)?.length ?? 0) - (/after (?:three|3) dup/i.test(problem) ? 1 : 0),
    };
  },
};

/* ---------- a convolution layer ---------- */

const Conv = z.object({
  height: z.number().int().min(1),
  width: z.number().int().min(1),
  channels: z.number().int().min(1).describe("Channels of the input"),
  filters: z.number().int().min(1),
  kernelHeight: z.number().int().min(1),
  kernelWidth: z.number().int().min(1),
  stride: z.number().int().min(1).describe("1 when the question gives none"),
  padding: z.number().int().min(0).describe("Zeros added on each side. 0 when the question gives none or says valid"),
  biases: z.boolean().describe("false only when the question says there are none"),
});

const conv: Algorithm<z.infer<typeof Conv>> = {
  name: "the size of a convolution layer",
  schema: Conv,
  read(problem) {
    const sizes = [...problem.matchAll(/(\d+)\s*[x×]\s*(\d+)(?:\s*[x×]\s*(\d+))?/g)].map((m) => m.slice(1).map((n) => (n ? Number(n) : 0)));
    const filters = /(\d+)\s+(?:(?!stride|pad|size)[a-z]+\s+){0,2}(?:\d+\s*[x×]\s*\d+\s+)?(?:filters|kernels)\b/i.exec(problem);
    const after = (word: string) => new RegExp(`\\b${word}\\w*\\s*(?:=|of|is|:)?\\s*(\\d+)(?!\\s*[x×\\d])`, "i").exec(problem);
    const [stride, padding] = [after("stride"), after("pad")];
    // One input with three sizes, one filter with two, and every word followed by its number.
    if (sizes.length !== 2 || !sizes[0][2] || sizes[1][2] || !filters || (/\bstride/i.test(problem) && !stride) || (/\bpad/i.test(problem) && !padding && !/\b(?:no|without|zero) padding/i.test(problem))) return null;
    const [[height, width, channels], [kernelHeight, kernelWidth]] = sizes;
    return { height, width, channels, filters: Number(filters[1]), kernelHeight, kernelWidth, stride: Number(stride?.[1] ?? 1), padding: Number(padding?.[1] ?? 0), biases: !/(?:no|without)(?: any)? bias/i.test(problem) };
  },
  run(c, problem) {
    const out = (n: number, k: number) => Math.floor((n + 2 * c.padding - k) / c.stride) + 1;
    const [h, w] = [out(c.height, c.kernelHeight), out(c.width, c.kernelWidth)];
    if (h < 1 || w < 1) return null;
    const each = c.kernelHeight * c.kernelWidth * c.channels;
    const total = c.filters * (each + (c.biases ? 1 : 0));
    const line = (n: number, k: number) => `\\left\\lfloor \\frac{${n} + 2 \\cdot ${c.padding} - ${k}}{${c.stride}} \\right\\rfloor + 1`;
    const given = (word: RegExp, usual: number, value: number) => (word.test(problem) ? allGiven([value], problem) : value === usual);
    return {
      concept: "The filter fits in once, and once more for every stride that is left. Each filter gives one output channel.",
      givens: [
        { symbol: "input", value: `${c.height} × ${c.width} × ${c.channels}`, meaning: "" },
        { symbol: "filters", value: `${c.filters} of ${c.kernelHeight} × ${c.kernelWidth}`, meaning: `stride ${c.stride}, padding ${c.padding}, ${c.biases ? "with" : "without"} biases` },
      ],
      steps: [
        { title: "Output height and width", explain: `$$\\text{out} = \\left\\lfloor \\frac{n + 2p - k}{s} \\right\\rfloor + 1$$\n\nHeight: $${line(c.height, c.kernelHeight)} = ${h}$. Width: $${line(c.width, c.kernelWidth)} = ${w}$. The $+1$ counts the first position of the filter.` },
        { title: "Output channels", explain: `One channel per filter: ${c.filters}.` },
        { title: "Parameters", explain: `A filter covers all ${c.channels} input channels, so it has $${c.kernelHeight} \\cdot ${c.kernelWidth} \\cdot ${c.channels} = ${each}$ weights${c.biases ? " and one bias" : ""}. For ${c.filters} filters: $${c.filters} \\cdot ${c.biases ? `(${each} + 1)` : each} = ${total}$.` },
      ],
      answer: `Output shape **${h} × ${w} × ${c.filters}**, with **${total} parameters**.`,
      sure: allGiven([c.height, c.width, c.channels, c.filters, c.kernelHeight, c.kernelWidth], problem) && given(/\bstrides?\b/i, 1, c.stride) && (/\b(?:no|without|zero) padding/i.test(problem) ? c.padding === 0 : given(/\bpad/i, 0, c.padding)) && c.biases !== /(?:no|without)(?: any)? bias|bias\w*\s*(?:=\s*false|are not|is not)/i.test(problem),
    };
  },
};

/* ---------- backpropagation ---------- */

const Backprop = z.object({
  input: z.array(z.number()).min(1).max(6),
  target: z.array(z.number()).min(1).max(6).describe("The wanted output, with its sign as the question writes it"),
  layers: z
    .array(
      z.object({
        name: z.string().max(12).describe("The letter of its weights in the question, such as W"),
        weights: z.array(z.array(z.number()).min(1).max(6)).min(1).max(6).describe("One row per unit of this layer: the weights that go INTO that unit"),
        biases: z.array(z.number()).max(6).describe("One per unit, or empty when there are none"),
        activation: z.enum(["sigmoid", "tanh", "relu", "linear"]),
      }),
    )
    .min(1)
    .max(4)
    .describe("From the first hidden layer to the output layer"),
  loss: z.enum(["(y-t)^2/2", "(y-t)^2"]),
  learningRate: z.number().min(0).describe("0 when the question gives none"),
});

const ACT = {
  sigmoid: { tex: "\\sigma(z)", slope: "a(1-a)", f: (z: number) => 1 / (1 + Math.exp(-z)), d: (a: number) => a * (1 - a) },
  tanh: { tex: "\\tanh(z)", slope: "1-a^2", f: Math.tanh, d: (a: number) => 1 - a * a },
  relu: { tex: "\\max(0, z)", slope: "1 \\text{ if } a>0,\\ \\text{else } 0", f: (z: number) => Math.max(0, z), d: (a: number) => (a > 0 ? 1 : 0) },
  linear: { tex: "z", slope: "1", f: (z: number) => z, d: () => 1 },
};
const four = (x: number) => String(Number(x.toPrecision(4)));
/** 0.5 as "0.5", ".5" or "0.50", and not as part of -0.5 or 10.5. */
const writtenAs = (n: number) => {
  const s = String(Math.abs(n));
  return `${n < 0 ? "-\\s*" : "(?<![\\d.]|-\\s*)"}${escape(s).replace(/^0(?=\\\.)/, "0?")}${s.includes(".") ? "0*" : "(?:\\.0+)?"}(?!\\d|\\.\\d)`;
};
const vec = (v: number[]) => `[${v.map(four).join(",\\ ")}]`;
const grid = (m: number[][]) => (m.length === 1 ? vec(m[0]) : `\\begin{bmatrix}${m.map((r) => r.map(four).join(" & ")).join(" \\\\ ")}\\end{bmatrix}`);

const backprop: Algorithm<z.infer<typeof Backprop>> = {
  name: "a forward and a backward pass through a small network",
  schema: Backprop,
  run({ input, target: read, layers: said, loss, learningRate }, problem) {
    const flat = problem.replace(/[−–](?=\s*\d)/g, "-");
    // A single target is taken from the text itself: a model likes to give it the sign of its neighbour.
    const stated = /\b(?:target|t)\b(?:\s+(?:output|value|t|y))?\s*(?:=|is|of)\s*\[?\s*(-?\s*\d*\.?\d+)(?!\s*,\s*-?\d)/i.exec(flat);
    const target = stated && read.length === 1 ? [Number(stated[1].replace(/\s/g, ""))] : read;
    // "Sigmoid everywhere" goes for the output too.
    const only = (["sigmoid", "tanh", "relu"] as const).filter((a) => new RegExp(a, "i").test(problem));
    const layers = only.length === 1 && !/\b(?:linear|identity)\b|no activation/i.test(problem) ? said.map((l) => ({ ...l, activation: only[0] })) : said.map((l) => ({ ...l }));
    // Biases of 0 that the question has none of are no biases.
    if (!/\bbias/i.test(problem) || /\b(?:no|without)(?: any)? bias/i.test(problem)) layers.forEach((l) => l.biases.every((b) => b === 0) && (l.biases = []));
    let size = input.length;
    for (const l of layers) {
      if (l.weights.some((r) => r.length !== size) || (l.biases.length && l.biases.length !== l.weights.length)) return null;
      size = l.weights.length;
    }
    if (target.length !== size) return null;
    const outs = [input];
    const steps: Trace["steps"] = [];
    const biased = layers.some((l) => l.biases.length);
    for (const [i, l] of layers.entries()) {
      const z = l.weights.map((r, k) => r.reduce((s, w, j) => s + w * outs[i][j], l.biases[k] ?? 0));
      outs.push(z.map(ACT[l.activation].f));
      steps.push({ title: i === layers.length - 1 ? "Forward: the output" : `Forward: hidden layer${layers.length > 2 ? ` ${i + 1}` : ""}`, explain: `$z = ${l.name}\\,${i ? "a" : "x"}${biased ? " + b" : ""} = ${vec(z)}$, and with $a = ${ACT[l.activation].tex}$ that gives $a = ${vec(outs[i + 1])}$.` });
    }
    const y = outs.at(-1)!;
    const k = loss === "(y-t)^2/2" ? 0.5 : 1;
    const L = y.reduce((s, v, i) => s + k * (v - target[i]) ** 2, 0);
    steps.push({ title: "Loss", explain: `$L = ${k === 0.5 ? "\\tfrac{1}{2}" : ""}\\sum (y-t)^2 = ${four(L)}$.` });
    const grads: number[][][] = [];
    let back = y.map((v, i) => 2 * k * (v - target[i]));
    let delta: number[] = [];
    const deltas: number[][] = [];
    for (let i = layers.length - 1; i >= 0; i--) {
      const l = layers[i];
      delta = back.map((g, u) => g * ACT[l.activation].d(outs[i + 1][u]));
      deltas[i] = delta;
      grads[i] = delta.map((d) => outs[i].map((a) => d * a));
      const from = i === layers.length - 1 ? `\\dfrac{\\partial L}{\\partial y} = ${k === 0.5 ? "y-t" : "2(y-t)"} = ${vec(back)}` : `${layers[i + 1].name}^T\\delta = ${vec(back)}`;
      steps.push({ title: `Backward: ${l.name}`, explain: `What arrives from the right is $${from}$. Times the slope of the activation, $${ACT[l.activation].slope}$, that is $\\delta = ${vec(delta)}$.\n\nEach weight's gradient is $\\delta$ of the unit it feeds times the value it carries, $${i ? "a" : "x"} = ${vec(outs[i])}$:\n\n$$\\frac{\\partial L}{\\partial ${l.name}} = ${grid(grads[i])}$$${l.biases.length ? `\n\nFor the biases it is $\\delta$ itself.` : ""}` });
      back = outs[i].map((_, j) => l.weights.reduce((s, r, u) => s + r[j] * delta[u], 0));
    }
    const moved = learningRate ? layers.map((l, i) => l.weights.map((r, u) => r.map((w, j) => w - learningRate * grads[i][u][j]))) : null;
    if (moved) steps.push({ title: "Update the weights", explain: `Each weight takes a step of ${learningRate} against its gradient.\n\n${layers.map((l, i) => `$$${l.name} \\leftarrow ${grid(moved[i])}$$`).join("\n\n")}` });
    const wanted = layers.flatMap((l) => [...new Set(l.weights.flat()), ...l.biases]);
    const kinds = [...new Set(layers.map((l) => l.activation))];
    // W in the order it was given. A square matrix can be read along its columns too, so the question has to say.
    // The numbers of one list, next to each other and in this order.
    const stands = (v: number[]) => new RegExp(v.map(writtenAs).join("[\\s,;&|()\\[\\]]+"), "i").test(flat);
    const square = layers.some((l) => l.weights.length > 1 && l.weights.length === l.weights[0].length);
    return {
      concept: "Go forward once and keep every activation. Then carry the error back: times the slope at each unit, times the weights between layers.",
      givens: [
        { symbol: "x", value: `$${vec(input)}$`, meaning: "input" },
        { symbol: "t", value: `$${vec(target)}$`, meaning: "target" },
        ...layers.map((l) => ({ symbol: l.name, value: `$${grid(l.weights)}$`, meaning: `${l.activation}, one row per unit${l.biases.length ? `, biases ${l.biases.join(", ")}` : ", no biases"}` })),
      ],
      steps,
      answer: [
        `Output: $${y.length === 1 ? four(y[0]) : vec(y)}$, loss: $${four(L)}$`,
        ...layers.map((l, i) => `$\\dfrac{\\partial L}{\\partial ${l.name}} = ${grid(grads[i])}$${l.biases.length ? `, $\\dfrac{\\partial L}{\\partial b} = ${vec(deltas[i])}$` : ""}`).reverse(),
        ...(moved ? layers.map((l, i) => `New $${l.name} = ${grid(moved[i])}$`) : []),
      ].join("\n\n"),
      sure:
        allGiven([...input, ...target, ...wanted].map(Math.abs), flat) &&
        layers.every((l) => l.biases.length === 0 || /\bbias/i.test(problem)) &&
        stands(input) && (stated !== null || (target.length > 1 && stands(target))) &&
        layers.every((l) => stands(l.weights.flat()) && l.biases.every((b) => stands([b]))) &&
        kinds.filter((a) => a !== "linear").length === only.length && (only.length === 1 ? kinds.length === 1 || /linear|identity/i.test(problem) : false) &&
        (k === 0.5) === /\/\s*2\b|1\/2|½|0\.5\s*\*?\s*\(|half/.test(problem) &&
        (!square || /\brows?\b|\binto\b|\bincoming\b/i.test(problem)) &&
        (learningRate ? allGiven([learningRate], problem) : !/learning rate/i.test(problem)),
    };
  },
};

/** The same ones by name, for exercises that make their own input. */
export const TEXTBOOK = { dijkstra, paging, scheduling, edit: wordTable("edit"), lcs: wordTable("lcs"), knapsack, keys, crc, vlsm, tcp, backprop, conv };

/* ---------- which one ---------- */

const KINDS: [RegExp, Algorithm][] = (
  [
    [/\bdijkstra/i, dijkstra],
    [/\bpage (?:faults?|replacement)|\bpage reference|\breference string/i, paging],
    [/\bround[- ]robin|\bSJF\b|\bSRTF\b|\bFCFS\b|shortest (?:job|remaining time)|first come,? first served|priority scheduling/i, scheduling],
    [/\b(?:edit|levenshtein) distance/i, wordTable("edit")],
    [/\blongest common subsequence|\bLCS\b/i, wordTable("lcs")],
    [/\bknapsack/i, knapsack],
    [/\bcandidate keys?|\bfunctional dependenc/i, keys],
    [/\bCRC\b|cyclic redundancy/i, crc],
    [/\bVLSM\b|variable[- ]length subnet/i, vlsm],
    [/\bssthresh\b|\bcongestion window\b|\bcwnd\b/i, tcp],
    [/\bback-?prop\w*|\bbackward pass\b/i, backprop],
    [/^(?=[\s\S]*\d\s*[x×]\s*\d+\s*[x×]\s*\d)(?=[\s\S]*\bconv\w*)(?=[\s\S]*\b(?:filters?|kernels?)\b)/i, conv],
    [/^(?=[\s\S]*\d)(?=[\s\S]*(?:\b(?:per|an?|each|every)\s+(?:second|minute|hour|day|month|year)\b|\b(?:daily|monthly)\b))(?=[\s\S]*\b(?:writes?|reads?|requests?|uploads?|QPS|queries|messages|posts|tweets|links|photos|videos|records)\b)(?=[\s\S]*(?:\bstorage\b|\bbandwidth\b|\bQPS\b|\b(?:writes|reads|requests|uploads|queries|messages) (?:per|a|\/) ?second))/i, capacity],
    [/^(?=[\s\S]*(?:\d\s*(?:%|percent)|\b0?\.9\d*))(?=[\s\S]*\b(?:availability|uptime)\b)/i, availability],
    [/\bPCA\b|\bprincipal components?\b/i, pca],
    [/^(?=[\s\S]*\d)(?=[\s\S]*\bavailab)(?=[\s\S]*(?:\bMTB?F\b|\bMTTF\b|mean time (?:between|to|before) failure))(?=[\s\S]*(?:\bMTTR\b|\brepair))/i, repair],
  ] as [RegExp, unknown][]
).map(([r, a]) => [r, a as Algorithm]);

/** The algorithm a question wants carried out, when code can do it. Not for "why does Dijkstra fail" or "write an LRU cache". */
export function algorithmFor(problem: string): Algorithm | null {
  // In "a read/write ratio" and "per write" nothing has to be written.
  const plain = problem.replace(/\b(?:reads?(?:\s*(?:to|\/|:|-|and|per)\s*)|(?:per|each|every|a|one)\s+)writes?\b|\bwrites?(?=\s*(?:to|\/|:|-)\s*reads?\b|\s+(?:ratio|qps|requests?|traffic|operations?)\b)/gi, "");
  if (/\b(?:prove|proof|write|implement|pseudocode|code|program|design|compare|why|how does|explain why|discuss)\b/i.test(plain)) return null;
  const hit = KINDS.filter(([r]) => r.test(problem));
  if (hit.length !== 1) return null;
  const [[, a]] = hit;
  if (a === knapsack && /\b(?:fractional|unbounded|greedy)\b/i.test(problem)) return null;
  if (a === keys && /\b(?:decompos|minimal cover|canonical cover|lossless)/i.test(problem)) return null;
  if (a === tcp && (!/\b(?:Reno|Tahoe)\b/i.test(problem) || /\bcubic\b|new ?reno/i.test(problem) || !/\bround|\bRTTs?\b|transmission/i.test(problem))) return null;
  if (a === backprop && /\b(?:RNN|LSTM|GRU|recurrent|convolution\w*|softmax|cross[- ]entropy|batch ?norm\w*|attention|momentum|adam|dropout)\b/i.test(problem)) return null;
  if (a === conv && (/\b(?:pool\w*|transposed?|deconv\w*|depth-?wise|separable|dilat\w*|group\w*|same padding|followed by|then|second)\b|padding\s*(?:=|is|of)?\s*["']?same/i.test(problem) || !/\b(?:output|parameters?|weights)\b/i.test(problem))) return null;
  if ((a === capacity || a === availability) && /\bhow many (?:\w+ )?(?:servers?|shards?|machines?|nodes|replicas|instances|copies)\b|\b(?:caches?|cached|shards?|compress\w*|MTBF|MTTR|mean time|correlated|grow(?:s|th|ing)?|characters?|code length|SLA credits?)\b/i.test(problem)) return null;
  if (a === pca && /\b(?:standardi[sz]\w*|correlation|project\w*|reconstruct\w*|transform\w*|kernel|SVD|singular|eigenvalues? (?:are|of)|covariance matrix (?:is|of|=)|reduce\w*|scores?)\b/i.test(problem)) return null;
  if (a === repair && /\b(?:replicas?|redundan\w*|parallel|series|servers|machines|components|systems)\b/i.test(problem)) return null;
  // Two policies to compare are two runs.
  if (a === paging && [/\bLRU\b|least recently/i, /\bFIFO\b/i, /\boptimal\b|\bOPT\b/i].filter((r) => r.test(problem)).length !== 1) return null;
  if (a === scheduling && ([/round[- ]robin/i, /\bSJF\b|shortest job/i, /\bSRTF\b|shortest remaining/i, /\bFCFS\b|first come/i, /priority scheduling/i].filter((r) => r.test(problem)).length !== 1 || /context switch|multilevel|I\/O|preemptive priority/i.test(problem))) return null;
  return (problem.match(/[\dA-Z]/g)?.length ?? 0) >= 4 ? a : null;
}
