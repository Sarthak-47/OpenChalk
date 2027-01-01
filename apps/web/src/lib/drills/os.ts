import { TEXTBOOK } from "../math/algorithms";
import { list, mean, round, sum, table, type Drill, type Step } from "./types";

const course = "Operating systems";

/* ---------- processor scheduling ---------- */

interface Job { name: string; arrival: number; burst: number; priority: number }
type Policy = "FCFS" | "SJF" | "SRTF" | "RR" | "PRIORITY";

/** One unit of time after the other, as the processor lives it. */
export function runJobs(jobs: Job[], policy: Policy, quantum = 0) {
  const left = jobs.map((j) => j.burst), end = jobs.map(() => 0);
  const bars: { who: string; from: number; to: number }[] = [];
  let queue: number[] = [], on = -1, slice = 0;
  for (let t = 0; left.some((x) => x > 0); t++) {
    queue.push(...jobs.flatMap((j, i) => (j.arrival === t ? [i] : [])));
    if (on >= 0 && (left[on] === 0 || (policy === "RR" && slice === quantum))) {
      if (left[on] > 0) queue.push(on);
      on = -1;
    }
    if (policy === "SRTF" && on >= 0) {
      queue.unshift(on);
      on = -1;
    }
    if (on < 0 && queue.length) {
      const rank = (i: number) => (policy === "SJF" || policy === "SRTF" ? left[i] : policy === "PRIORITY" ? jobs[i].priority : 0);
      const first = policy === "RR" || policy === "FCFS" ? queue[0] : [...queue].sort((a, b) => rank(a) - rank(b) || jobs[a].arrival - jobs[b].arrival)[0];
      on = first;
      slice = 0;
      queue = queue.filter((i) => i !== first);
    }
    if (on < 0) continue;
    left[on]--;
    slice++;
    end[on] = t + 1;
    const last = bars.at(-1);
    if (last?.who === jobs[on].name && last.to === t && (policy !== "RR" || slice > 1)) last.to = t + 1;
    else bars.push({ who: jobs[on].name, from: t, to: t + 1 });
  }
  const turn = jobs.map((j, i) => end[i] - j.arrival);
  return { bars, end, turn, wait: turn.map((x, i) => x - jobs[i].burst) };
}

const POLICY: Record<Policy, string> = {
  FCFS: "First come, first served (FCFS)",
  SJF: "Shortest job first (SJF), which does not interrupt a running process",
  SRTF: "Shortest remaining time first (SRTF), which does interrupt",
  RR: "Round robin",
  PRIORITY: "Priority scheduling without interrupting, where the smallest number is the most urgent",
};

const scheduling: Drill = {
  id: "cpu-scheduling",
  course,
  title: "CPU scheduling",
  about: "FCFS, SJF, SRTF, round robin and priorities: waiting and turnaround time",
  make(luck, level) {
    const policy = luck.pick<Policy>(level === 1 ? ["FCFS", "SJF"] : level === 2 ? ["SRTF", "RR", "SJF"] : ["SRTF", "RR", "PRIORITY"]);
    const n = level === 3 ? 5 : 4;
    const arrivals = [0, ...luck.different(n - 1, 1, level === 3 ? 9 : 7).sort((a, b) => a - b)];
    const bursts = luck.different(n, 2, level === 1 ? 8 : 10), priorities = luck.shuffle([1, 2, 3, 4, 5]);
    const jobs = arrivals.map((arrival, i) => ({ name: `P${i + 1}`, arrival, burst: bursts[i], priority: priorities[i] }));
    const quantum = policy === "RR" ? luck.int(2, 4) : 0;
    const r = runJobs(jobs, policy, quantum);
    const rule = policy === "RR" ? ` with a time quantum of ${quantum} ms. A process that arrives just as another is interrupted joins the queue first` : policy === "SRTF" ? ". On a tie, the process that arrived first goes on" : "";
    const question = `These processes share one CPU. Times are in milliseconds.\n\n${table(["Process", "Arrival", "Burst", ...(policy === "PRIORITY" ? ["Priority"] : [])], jobs.map((j) => [j.name, j.arrival, j.burst, ...(policy === "PRIORITY" ? [j.priority] : [])]))}\n\n**${POLICY[policy]}**${rule}. What are the average waiting time and the average turnaround time?`;
    const t = TEXTBOOK.scheduling.run({ policy, quantum, lowIsUrgent: true, processes: jobs }, question)!;
    const other = { SJF: "SRTF", SRTF: "SJF", RR: "FCFS", PRIORITY: "FCFS", FCFS: "SJF" }[policy] as Policy;
    const w = mean(r.wait), tt = mean(r.turn), o = runJobs(jobs, other);
    return {
      question,
      asks: [
        { label: "Average waiting time", kind: "number", answer: w, decimals: 2, unit: "ms", slips: [
          [tt, "That is the average turnaround time. Waiting leaves out the burst itself."],
          [mean(r.end.map((e, i) => e - jobs[i].burst)), "This counts from time 0. A process only waits from the moment it arrives, so take its arrival away."],
          [mean(o.wait), `That is what ${other} gives. Look again at the rule of this one.`],
          [sum(r.wait), "That is the total. Divide by the number of processes."],
        ] },
        { label: "Average turnaround time", kind: "number", answer: tt, decimals: 2, unit: "ms", slips: [
          [w, "That is the average waiting time. Turnaround has the burst in it too."],
          [mean(r.end), "That is the average completion time. Take each arrival away."],
          [mean(o.turn), `That is what ${other} gives. Look again at the rule of this one.`],
          [sum(r.turn), "That is the total. Divide by the number of processes."],
        ] },
      ],
      idea: t.concept,
      steps: t.steps.map((s, i): Step => (i ? s : { ...s, figure: { kind: "timeline", bars: r.bars } })),
    };
  },
};

/* ---------- page replacement ---------- */

export function faultsOf(refs: number[], frames: number, policy: "FIFO" | "LRU" | "OPT") {
  let held: number[] = []; // the next victim of FIFO and LRU is always at the front
  let faults = 0, lastOut: number | null = null;
  refs.forEach((p, i) => {
    if (held.includes(p)) {
      if (policy === "LRU") held = [...held.filter((x) => x !== p), p];
      return;
    }
    faults++;
    if (held.length === frames) {
      const ahead = refs.slice(i + 1), when = (x: number) => (ahead.includes(x) ? ahead.indexOf(x) : Infinity);
      lastOut = policy === "OPT" ? held.reduce((a, b) => (when(b) > when(a) ? b : a)) : held[0];
      held = held.filter((x) => x !== lastOut);
    }
    held.push(p);
  });
  return { faults, lastOut };
}

const paging: Drill = {
  id: "page-replacement",
  course,
  title: "Page replacement",
  about: "FIFO, LRU and optimal: count the page faults",
  make(luck, level) {
    const policy = luck.pick(level === 1 ? (["FIFO", "LRU"] as const) : (["FIFO", "LRU", "OPT"] as const));
    const frames = level === 3 ? 4 : 3, n = [10, 14, 18][level - 1], pages = level === 3 ? 7 : 5;
    const refs: number[] = [];
    while (refs.length < n) {
      const p = refs.length > 3 && luck.next() < 0.45 ? luck.pick(refs.slice(-4)) : luck.int(0, pages);
      if (p !== refs.at(-1)) refs.push(p);
    }
    const { faults, lastOut } = faultsOf(refs, frames, policy);
    if (faults > n - 2 || faults < frames + 2 || lastOut === null) return null;
    const name = { FIFO: "first in, first out (FIFO)", LRU: "least recently used (LRU)", OPT: "the optimal policy (OPT)" }[policy];
    const question = `A process refers to these pages, in this order:\n\n**${refs.join(", ")}**\n\nIt has **${frames} frames**, all empty at the start. How many page faults happen with ${name}?`;
    const t = TEXTBOOK.paging.run({ policy, frames, references: refs }, question)!;
    return {
      question,
      asks: [
        { label: "Page faults", kind: "number", answer: faults, slips: [
          [n - faults, "That is the number of hits. A fault is a page that is not in a frame yet."],
          [faults - frames, `The first ${frames} pages are faults too: the frames start empty.`],
          ...(["FIFO", "LRU", "OPT"] as const).filter((p) => p !== policy).map((p): [number, string] => [faultsOf(refs, frames, p).faults, `That is the count for ${p}. For ${policy}: ${t.concept}`]),
        ] },
        // With the optimal policy, several pages can be equally good to throw out.
        ...(policy === "OPT" ? [] : [{ label: "The last page that is thrown out", kind: "number" as const, answer: lastOut }]),
      ],
      idea: t.concept,
      steps: t.steps,
    };
  },
};

/* ---------- disk arm ---------- */

type Arm = "FCFS" | "SSTF" | "SCAN" | "C-SCAN" | "LOOK" | "C-LOOK";
export function armPath(policy: Arm, head: number, asked: number[], up: boolean, max: number): number[] {
  const low = asked.filter((x) => x < head).sort((a, b) => b - a), high = asked.filter((x) => x >= head).sort((a, b) => a - b);
  const [near, far] = up ? [high, low] : [low, high];
  const [end, other] = up ? [max, 0] : [0, max];
  if (policy === "FCFS") return [head, ...asked];
  if (policy === "SSTF") {
    const out = [head], left = [...asked];
    while (left.length) out.push(left.splice(left.reduce((b, x, i) => (Math.abs(x - out.at(-1)!) < Math.abs(left[b] - out.at(-1)!) ? i : b), 0), 1)[0]);
    return out;
  }
  if (policy === "SCAN") return [head, ...near, ...(far.length ? [end, ...far] : [])];
  if (policy === "LOOK") return [head, ...near, ...far];
  const back = [...far].reverse();
  return policy === "C-LOOK" ? [head, ...near, ...back] : [head, ...near, ...(back.length ? [end, other, ...back] : [])];
}
export const travel = (stops: number[]) => sum(stops.slice(1).map((s, i) => Math.abs(s - stops[i])));

const disk: Drill = {
  id: "disk-scheduling",
  course,
  title: "Disk scheduling",
  about: "SSTF, SCAN, C-SCAN, LOOK: how far the head travels",
  make(luck, level) {
    const policy = luck.pick<Arm>(level === 1 ? ["FCFS", "SSTF"] : level === 2 ? ["SSTF", "SCAN", "LOOK"] : ["SCAN", "C-SCAN", "LOOK", "C-LOOK"]);
    const max = 199, [head, ...asked] = luck.different(level === 1 ? 7 : 9, 3, 196), up = luck.next() < 0.5;
    if (!asked.some((x) => x < head) || !asked.some((x) => x > head)) return null;
    const stops = armPath(policy, head, asked, up, max), total = travel(stops);
    if (policy === "SSTF") {
      // No ties: then there is one way only.
      const left = new Set(asked);
      for (const at of stops) {
        left.delete(at);
        const d = [...left].map((x) => Math.abs(x - at)).sort((a, b) => a - b);
        if (d.length > 1 && d[0] === d[1]) return null;
      }
    }
    const way = up ? "larger" : "smaller", directed = policy !== "FCFS" && policy !== "SSTF", circular = policy.startsWith("C-");
    const rule = {
      FCFS: "Serve the requests in the order they came.",
      SSTF: "Always go to the request nearest to where the head is now.",
      SCAN: "Go on to the very end of the disk, then turn round. It is the lift that always rides to the last floor.",
      LOOK: "As SCAN, but turn round at the last request, not at the end of the disk.",
      "C-SCAN": "Serve in one direction only. At the end of the disk, go back to the other end and start again from there.",
      "C-LOOK": "Serve in one direction only, and jump back from the last request to the farthest one waiting.",
    }[policy];
    const others: Arm[] = ["SCAN", "LOOK", "C-SCAN", "C-LOOK", "SSTF"];
    return {
      question: `A disk has cylinders 0 to ${max}. The head is at cylinder **${head}**${directed ? ` and moves towards the ${way} numbers` : ""}. These requests are waiting, in the order they came:\n\n**${asked.join(", ")}**\n\nWith **${policy}**, how many cylinders does the head cross until the last request is served?${circular ? " Count the way back as well." : ""}`,
      asks: [{ label: "Head movement", kind: "number", answer: total, unit: "cylinders", slips: [
        ...others.filter((p) => p !== policy).map((p): [number, string] => [travel(armPath(p, head, asked, up, max)), `That is the movement with ${p}. For ${policy}: ${rule}`]),
        ...(directed ? [[travel(armPath(policy, head, asked, !up, max)), `The head starts towards the ${way} numbers.`] as [number, string]] : []),
        ...(policy === "C-SCAN" ? [[total - max, "The way back from one end to the other counts as well."] as [number, string]] : []),
      ] }],
      idea: rule,
      steps: [
        { title: "Put the stops in order", explain: `${rule}\n\n${stops.join(" → ")}`, figure: { kind: "path", stops, max } },
        { title: "Add up the distances", explain: table(["From", "To", "Cylinders"], stops.slice(1).map((s, i) => [stops[i], s, Math.abs(s - stops[i])])) },
        { title: "Total", explain: `${stops.slice(1).map((s, i) => Math.abs(s - stops[i])).join(" + ")} = **${total}** cylinders.` },
      ],
    };
  },
};

/* ---------- banker's algorithm ---------- */

const banker: Drill = {
  id: "bankers-algorithm",
  course,
  title: "Banker's algorithm",
  about: "Need, safe states and the order in which processes can finish",
  make(luck, level) {
    const n = level === 1 ? 3 : level === 2 ? 4 : 5, kinds = level === 1 ? 2 : 3, names = ["A", "B", "C"].slice(0, kinds);
    const rows = (hi: number) => Array.from({ length: n }, () => names.map(() => luck.int(0, hi)));
    const has = rows(3), need = rows(level === 1 ? 4 : 5), most = has.map((r, i) => r.map((x, k) => x + need[i][k]));
    const free = names.map(() => luck.int(1, 3));
    const fits = (i: number, w: number[]) => need[i].every((x, k) => x <= w[k]);
    const at = [...free], order: number[] = [], log: (string | number)[][] = [];
    for (let went = true; went; ) {
      went = false;
      for (let i = 0; i < n; i++)
        if (!order.includes(i) && fits(i, at)) {
          has[i].forEach((x, k) => (at[k] += x));
          order.push(i);
          log.push([`P${i}`, need[i].join(" "), at.map((x, k) => x - has[i][k]).join(" "), at.join(" ")]);
          went = true;
        }
    }
    const safe = order.length === n, first = need.filter((_, i) => fits(i, free)).length;
    // One in three is unsafe, and not at a glance.
    if (!first || (!safe && luck.next() < 0.5)) return null;
    const who = luck.int(0, n - 1), stuck = need.flatMap((_, i) => (order.includes(i) ? [] : [`P${i}`]));
    return {
      question: `A system has resources of ${kinds} kinds, ${list(names)}. Right now it stands like this:\n\n${table(["Process", "Holds", "May need at most"], has.map((r, i) => [`P${i}`, r.join(" "), most[i].join(" ")]))}\n\nStill free: **${free.join(" ")}** (in the order ${names.join(" ")}). Use the banker's algorithm.`,
      asks: [
        { label: `What P${who} may still ask for (${names.join(" ")})`, kind: "text", answer: need[who].join(" "), form: names.map(() => "0").join(" "), compare: "loose", slips: [[most[who].join(" "), "That is the most it can ever need. Take away what it already holds."]] },
        { label: "Processes that could finish first, with only what is free now", kind: "number", answer: first },
        { label: "The state is", kind: "choice", options: ["safe", "unsafe"], answer: safe ? "safe" : "unsafe" },
      ],
      idea: "Need is the maximum minus what is held. Look for a process whose need fits into what is free, let it finish, take back all it held, and look again.",
      steps: [
        { title: "Need = maximum − holds", explain: table(["Process", ...names], need.map((r, i) => [`P${i}`, ...r])) },
        { title: "Who can finish with what is free?", explain: `Free: ${free.join(" ")}. ${need.map((r, i) => `P${i} needs ${r.join(" ")}: ${fits(i, free) ? "yes" : "no"}`).join(". ")}.` },
        { title: "Let them finish one after the other", explain: `Each one gives back everything it held.\n\n${table(["Finishes", "Its need", "Free before", "Free after"], log)}` },
        { title: "Safe or not", explain: safe ? `All of them finish, for example in the order ${order.map((i) => `P${i}`).join(", ")}. So the state is **safe**.` : `Now ${at.join(" ")} is free, and that is not enough for ${list(stuck)}. So the state is **unsafe**: a deadlock is possible, though not certain.` },
      ],
    };
  },
};

/* ---------- access time ---------- */

const access: Drill = {
  id: "effective-access-time",
  course,
  title: "Effective access time",
  about: "TLB hits, page tables in memory and page faults",
  make(luck, level) {
    const h = luck.pick([80, 85, 90, 95, 98]), tlb = luck.pick([2, 5, 10, 20]), mem = luck.pick([50, 80, 100, 120, 200]), walks = level === 1 ? 1 : luck.int(2, 3);
    const hit = tlb + mem, miss = tlb + (walks + 1) * mem, base = (h / 100) * hit + (1 - h / 100) * miss;
    const tables = walks === 1 ? "The page table is in memory" : `The page table has ${walks} levels, all in memory`;
    if (level < 3)
      return {
        question: `Looking in the TLB takes **${tlb} ns**, one access to memory **${mem} ns**. ${tables}. The TLB has the page in **${h} %** of all cases, and there are no page faults. What is the effective memory access time?`,
        asks: [{ label: "Effective access time", kind: "number", answer: base, decimals: 2, unit: "ns", slips: [
          [(h / 100) * hit + (1 - h / 100) * (walks + 1) * mem, "On a miss the time in the TLB is spent as well: it was searched first."],
          [(h / 100) * hit + (1 - h / 100) * (tlb + walks * mem), "After the page table, memory has to be read once more for the data itself."],
          [(h / 100) * hit + (1 - h / 100) * (tlb + 2 * mem), `Each of the ${walks} levels is one access to memory of its own.`],
          [(1 - h / 100) * hit + (h / 100) * miss, "Hit and miss are swapped."],
        ] }],
        idea: "Work out the time of a hit and of a miss, then weigh them by how often each happens.",
        steps: [
          { title: "A hit", explain: `Search the TLB, then read the data: $${tlb} + ${mem} = ${hit}$ ns.` },
          { title: "A miss", explain: `Search the TLB, read ${walks === 1 ? "the page table" : `${walks} levels of the page table`}, then the data: $${tlb} + ${walks + 1} \\times ${mem} = ${miss}$ ns.` },
          { title: "Weigh them", explain: `$${h / 100} \\times ${hit} + ${round(1 - h / 100)} \\times ${miss} = ${round(base)}$ ns.` },
        ],
      };
    const ms = luck.pick([4, 5, 8, 10]), one = luck.pick([10_000, 20_000, 50_000, 100_000]), slow = base + (ms * 1e6) / one;
    return {
      question: `Looking in the TLB takes **${tlb} ns**, one access to memory **${mem} ns**. ${tables}. The TLB has the page in **${h} %** of all cases. One access in **${one.toLocaleString("en-US")}** is a page fault, which costs **${ms} ms** on top. What is the effective memory access time?`,
      asks: [
        { label: "Without page faults", kind: "number", answer: base, decimals: 2, unit: "ns", slips: [[(h / 100) * hit + (1 - h / 100) * (walks + 1) * mem, "On a miss the time in the TLB is spent as well."]] },
        { label: "With page faults", kind: "number", answer: slow, decimals: 2, unit: "ns", slips: [[base + (ms * 1e3) / one, "A millisecond has 1,000,000 nanoseconds."], [(ms * 1e6) / one, "That is only what the faults add. The normal access is still needed."]] },
      ],
      idea: "First the time without faults. Then add the cost of a fault times how rarely it happens, in the same unit.",
      steps: [
        { title: "Hit and miss in the TLB", explain: `Hit: $${tlb} + ${mem} = ${hit}$ ns. Miss: $${tlb} + ${walks + 1} \\times ${mem} = ${miss}$ ns.` },
        { title: "Without faults", explain: `$${h / 100} \\times ${hit} + ${round(1 - h / 100)} \\times ${miss} = ${round(base)}$ ns.` },
        { title: "What the faults add", explain: `${ms} ms are ${(ms * 1e6).toLocaleString("en-US")} ns. Spread over ${one.toLocaleString("en-US")} accesses: $${round((ms * 1e6) / one)}$ ns each.` },
        { title: "Together", explain: `$${round(base)} + ${round((ms * 1e6) / one)} = ${round(slow)}$ ns. Even so few faults matter.` },
      ],
    };
  },
};

/* ---------- sizes of a page table ---------- */

const sizes: Drill = {
  id: "page-table-size",
  course,
  title: "Page tables and addresses",
  about: "Offset bits, page numbers and how large the table gets",
  make(luck, level) {
    const offset = luck.int(10, 14), entry = luck.pick([2, 4, 8]), physical = luck.pick([30, 32, 34, 36]), bits = level === 1 ? luck.pick([20, 24, 28]) : 32;
    const pages = bits - offset, tableKb = (2 ** pages * entry) / 1024, perPage = offset - Math.log2(entry), levels = Math.ceil(pages / perPage);
    if (tableKb < 1) return null;
    const size = (b: number) => (b >= 20 ? `${2 ** (b - 20)} MB` : `${2 ** (b - 10)} KB`);
    return {
      question: `A computer has logical addresses of **${bits} bits** and pages of **${size(offset)}**.${level > 1 ? ` Physical addresses have **${physical} bits**.` : ""} Each entry of the page table takes **${entry} bytes**.`,
      asks: [
        { label: "Bits for the offset", kind: "number", answer: offset, unit: "bits", slips: [[offset - 10, "A page is counted in bytes: 1 KB is $2^{10}$ bytes."], [pages, "That is the page number. The offset says where inside the page."]] },
        level === 1 ? { label: "Bits for the page number", kind: "number", answer: pages, unit: "bits" } : { label: "Bits for the frame number", kind: "number", answer: physical - offset, unit: "bits", slips: [[pages, "That is the page number, of the logical address. Frames belong to the physical one."]] },
        { label: "Size of the whole page table", kind: "number", answer: tableKb, unit: "KB", slips: [[tableKb / entry, `Each entry takes ${entry} bytes, not one.`], [tableKb * 1024, "That is in bytes. The answer is wanted in KB."], [tableKb / 1024, "That is in MB. The answer is wanted in KB."]] },
        ...(level === 3 ? [{ label: "Levels needed, if each part of the table has to fit into one page", kind: "number" as const, answer: levels }] : []),
      ],
      idea: "The offset counts the bytes in a page. What is left of the address is the page number, and the table has one entry for each page.",
      steps: [
        { title: "Offset", explain: `${size(offset)} are $2^{${offset}}$ bytes, so the offset takes **${offset} bits**.` },
        { title: "Page number", explain: `$${bits} - ${offset} = ${pages}$ bits, so there are $2^{${pages}}$ pages.${level > 1 ? ` The offset is the same in the physical address, so the frame number has $${physical} - ${offset} = ${physical - offset}$ bits.` : ""}` },
        { title: "The table", explain: `One entry for each page: $2^{${pages}} \\times ${entry}$ bytes $= ${tableKb.toLocaleString("en-US")}$ KB.` },
        ...(level === 3 ? [{ title: "Levels", explain: `A page holds $2^{${offset}} / ${entry} = 2^{${perPage}}$ entries, so each level uses up ${perPage} bits. $\\lceil ${pages} / ${perPage} \\rceil = ${levels}$.` }] : []),
      ],
    };
  },
};

export const OS = [scheduling, paging, disk, banker, access, sizes];
