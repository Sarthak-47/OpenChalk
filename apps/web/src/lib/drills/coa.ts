import { group, mean, round, sum, table, type Drill } from "./types";

const course = "Computer organisation";
type Numbers = [number, string][];
const size = (bytes: number) => (bytes >= 2 ** 30 ? `${bytes / 2 ** 30} GB` : bytes >= 2 ** 20 ? `${bytes / 2 ** 20} MB` : bytes >= 1024 ? `${bytes / 1024} KB` : `${bytes} bytes`);

/* ---------- caches ---------- */

const fields: Drill = {
  id: "cache-address",
  course,
  title: "Cache address fields",
  about: "Tag, index and offset for direct-mapped and set-associative caches",
  make(luck, level) {
    const address = level === 1 ? luck.pick([16, 20, 24]) : 32, cache = luck.int(13, 20), block = luck.int(4, 7), ways = level === 1 ? 0 : luck.int(1, level === 2 ? 2 : 4);
    const index = cache - block - ways, tag = address - index - block;
    if (tag < 3 || index < 3) return null;
    const lines = 2 ** (cache - block), kilobits = (lines * (tag + 1)) / 1024;
    return {
      question: `A cache of **${size(2 ** cache)}** has blocks of **${size(2 ** block)}** and is **${ways ? `${2 ** ways}-way set associative` : "direct mapped"}**. Addresses have **${address} bits** and name single bytes.`,
      asks: [
        { label: "Offset", kind: "number", answer: block, unit: "bits" },
        { label: ways ? "Set index" : "Line index", kind: "number", answer: index, unit: "bits", slips: [...(ways ? ([[index + ways, `That counts the lines. ${2 ** ways} of them share one set.`]] as Numbers) : []), [cache, "That is all bytes of the cache. Divide by the size of a block first."]] },
        { label: "Tag", kind: "number", answer: tag, unit: "bits", slips: [[address - index, "Take the offset away as well."]] },
        ...(level === 3 ? [{ label: "Memory for all tags, with one valid bit for each line", kind: "number" as const, answer: kilobits, decimals: 2, unit: "Kbit", slips: [[(lines * tag) / 1024, "Each line has a valid bit as well."], [(2 ** index * (tag + 1)) / 1024, "Every line has a tag of its own, not every set."]] as Numbers }] : []),
      ],
      idea: "The offset finds the byte in the block, the index finds the set, and the tag is what is left of the address.",
      steps: [
        { title: "Offset", explain: `A block has $2^{${block}}$ bytes: **${block} bits**.` },
        { title: "Lines and sets", explain: `$2^{${cache}} / 2^{${block}} = 2^{${cache - block}}$ lines.${ways ? ` With $2^{${ways}}$ lines in a set, that makes $2^{${index}}$ sets.` : " Each line is a place of its own."} So the index has **${index} bits**.` },
        { title: "Tag", explain: `$${address} - ${index} - ${block} = ${tag}$ bits.` },
        ...(level === 3 ? [{ title: "Memory for the tags", explain: `Each of the $2^{${cache - block}}$ = ${group(lines)} lines keeps $${tag} + 1$ bits: $${group(lines)} \\times ${tag + 1} / 1024 = ${round(kilobits)}$ Kbit.` }] : []),
      ],
    };
  },
};

/** Blocks asked for one after the other, LRU within a set. */
export function cacheHits(blocks: number[], sets: number, ways: number): boolean[] {
  const held = Array.from({ length: sets }, () => [] as number[]);
  return blocks.map((b) => {
    const s = held[b % sets], hit = s.includes(b);
    if (hit) s.splice(s.indexOf(b), 1);
    else if (s.length === ways) s.shift();
    s.push(b);
    return hit;
  });
}

const trace: Drill = {
  id: "cache-hits",
  course,
  title: "Hits and misses in a cache",
  about: "Follow a list of block numbers through the cache",
  make(luck, level) {
    const ways = level === 1 ? 1 : level === 2 ? 2 : luck.pick([2, 4]), sets = level === 1 ? 4 : ways === 4 ? 2 : 4, n = [9, 12, 15][level - 1];
    const pool = luck.different(level === 3 ? 8 : 6, 0, 20), blocks = Array.from({ length: n }, () => luck.pick(pool));
    if (blocks.some((b, i) => b === blocks[i - 1])) return null;
    const hits = cacheHits(blocks, sets, ways), h = hits.filter(Boolean).length;
    if (h < 2 || h > n - 4) return null;
    const held = Array.from({ length: sets }, () => [] as number[]);
    const rows = blocks.map((b, i) => {
      const s = b % sets, before = [...held[s]];
      held[s] = [...before.filter((x) => x !== b), b].slice(-ways);
      const out = before.find((x) => !held[s].includes(x));
      return [b, s, hits[i] ? "hit" : `**miss**${out === undefined ? "" : `, ${out} goes`}`, held[s].join(", ")];
    });
    return {
      question: `A cache has **${sets * ways} lines**${ways > 1 ? ` and is **${ways}-way set associative** with LRU` : " and is **direct mapped**"}. It is empty at the start. The processor asks for these memory blocks:\n\n**${blocks.join(", ")}**`,
      asks: [
        { label: "Hits", kind: "number", answer: h, slips: [[n - h, "Those are the misses."], ...(ways > 1 ? ([[cacheHits(blocks, sets * ways, 1).filter(Boolean).length, `That is for a direct-mapped cache. Here a block may go to any of the ${ways} lines of its set.`]] as Numbers) : []), [cacheHits(blocks, 1, sets * ways).filter(Boolean).length, "That is for a cache in which every block may go anywhere."]] },
        { label: "Hit rate", kind: "number", answer: (100 * h) / n, decimals: 1, unit: "%" },
      ],
      idea: `Block $b$ may only go to ${ways > 1 ? "set" : "line"} $b \\bmod ${sets}$.${ways > 1 ? " Within the set, the one not used for the longest time goes." : " Whatever was there goes."}`,
      steps: [
        { title: ways > 1 ? "Sets" : "Lines", explain: ways > 1 ? `$${sets * ways} / ${ways} = ${sets}$ sets, so block $b$ belongs in set $b \\bmod ${sets}$.` : `Block $b$ belongs in line $b \\bmod ${sets}$.` },
        { title: "Follow the blocks", explain: table(["Block", ways > 1 ? "Set" : "Line", "Result", ways > 1 ? "In the set after it, oldest first" : "In the line after it"], rows) },
        { title: "Count", explain: `${h} hits of ${n}: $${h} / ${n} = ${round((100 * h) / n, 1)}\\,\\%$.` },
      ],
    };
  },
};

const amat: Drill = {
  id: "average-access-time",
  course,
  title: "Average memory access time",
  about: "One or two levels of cache, and what misses cost",
  make(luck, level) {
    const h1 = luck.int(1, 2), m1 = luck.pick([2, 4, 5, 8, 10]), h2 = luck.int(8, 20), m2 = luck.pick([10, 20, 25, 40, 50]), mem = luck.pick([60, 80, 100, 150, 200]);
    if (level === 1) {
      const t = h1 + (m1 / 100) * mem;
      return {
        question: `A cache answers in **${h1} ns** and misses **${m1} %** of the time. A miss costs **${mem} ns** more. What is the average memory access time?`,
        asks: [{ label: "Average access time", kind: "number", answer: t, decimals: 2, unit: "ns", slips: [[(1 - m1 / 100) * h1 + (m1 / 100) * mem, `The ${mem} ns come on top of the time in the cache, which is spent on every access.`], [h1 + m1 * mem, `${m1} % is ${m1 / 100}.`]] }],
        idea: "Average time = time of a hit + share of misses × what a miss costs.",
        steps: [
          { title: "What the misses add", explain: `$${m1 / 100} \\times ${mem} = ${round((m1 / 100) * mem)}$ ns on average.` },
          { title: "Add the hit time", explain: `$${h1} + ${round((m1 / 100) * mem)} = ${round(t)}$ ns.` },
        ],
      };
    }
    const miss1 = h2 + (m2 / 100) * mem, t = h1 + (m1 / 100) * miss1, per = luck.pick([20, 30, 40]), base = luck.pick([1, 1.2, 1.5]), cpi = base + (1 + per / 100) * (t - h1);
    return {
      question: `The first cache answers in **${h1} ns** and misses **${m1} %** of its accesses. The second answers in **${h2} ns** and misses **${m2} %** of those that reach it. Main memory takes **${mem} ns**. Each level is asked only after the one before has missed.${level === 3 ? ` One cycle takes **1 ns**. Without any misses an instruction takes **${base} cycles**, and **${per} %** of the instructions also read or write data.` : ""}`,
      asks: [
        { label: "Average access time", kind: "number", answer: t, decimals: 2, unit: "ns", slips: [
          [h1 + (m1 / 100) * h2 + (m2 / 100) * mem, `The ${m2} % are of those that reach the second cache, not of all accesses.`],
          [h1 + (m1 / 100) * ((1 - m2 / 100) * h2 + (m2 / 100) * mem), "The time in the second cache is spent on its misses as well."],
        ] },
        { label: "Share of all accesses that reach main memory", kind: "number", answer: (m1 * m2) / 100, decimals: 2, unit: "%", slips: [[m2, "That is the local miss rate of the second cache."]] },
        ...(level === 3 ? [{ label: "Cycles for each instruction, with misses", kind: "number" as const, answer: cpi, decimals: 2, slips: [[base + (t - h1), "Data is read as well. So there is more than one access for each instruction."], [base + (per / 100) * (t - h1), "Every instruction has to be fetched from memory as well."]] as Numbers }] : []),
      ],
      idea: "Work from the back: what a miss in the first cache costs is the average time of the second.",
      steps: [
        { title: "The second cache", explain: `$${h2} + ${m2 / 100} \\times ${mem} = ${round(miss1)}$ ns. That is what a miss in the first one costs.` },
        { title: "The first cache", explain: `$${h1} + ${m1 / 100} \\times ${round(miss1)} = ${round(t, 3)}$ ns.` },
        { title: "Down to memory", explain: `$${m1 / 100} \\times ${m2 / 100} = ${round((m1 * m2) / 10_000, 4)}$, which is ${round((m1 * m2) / 100)} % of all accesses.` },
        ...(level === 3 ? [{ title: "Cycles for each instruction", explain: `Each instruction makes $1 + ${per / 100} = ${1 + per / 100}$ accesses. Each costs $${round(t - h1, 3)}$ cycles on average beyond a hit: $${base} + ${1 + per / 100} \\times ${round(t - h1, 3)} = ${round(cpi, 3)}$.` }] : []),
      ],
    };
  },
};

/* ---------- numbers in the machine ---------- */

/** The 32 bits, from the machine itself. */
export function floatBits(x: number): string {
  const v = new DataView(new ArrayBuffer(4));
  v.setFloat32(0, x);
  return v.getUint32(0).toString(2).padStart(32, "0");
}
const hex = (bits: string) => (bits.match(/.{4}/g) ?? []).map((b) => parseInt(b, 2).toString(16).toUpperCase()).join("");

const ieee: Drill = {
  id: "ieee-754",
  course,
  title: "IEEE 754 numbers",
  about: "From a decimal number to its 32 bits, and back",
  make(luck, level) {
    const whole = luck.int(level === 1 ? 2 : 0, level === 3 ? 400 : 60), parts = level === 1 ? 4 : level === 2 ? 16 : 64, x = (whole + luck.int(0, parts - 1) / parts) * (luck.next() < 0.5 ? -1 : 1);
    if (!x || Number.isInteger(x) && level > 1) return null;
    const bits = floatBits(x), e = parseInt(bits.slice(1, 9), 2), man = bits.slice(9), short = man.replace(/0+$/, "") || "0", plain = Math.abs(x).toString(2), sign = x < 0;
    const toBits = level < 3 || luck.next() < 0.5;
    const idea = "A sign bit, then the exponent plus 127 in 8 bits, then what comes after the leading 1 in 23 bits.";
    if (!toBits)
      return {
        question: `A 32-bit register holds **0x${hex(bits)}**. It is a number in IEEE 754 single precision.`,
        asks: [
          { label: "Exponent, without the bias", kind: "number", answer: e - 127, slips: [[e, "Take away the bias, 127."]] },
          { label: "The number", kind: "number", answer: x, decimals: 6, slips: [[-x, "Look at the first bit: 1 is negative."], [(x / 2 ** (e - 127) - Math.sign(x)) * 2 ** (e - 127), "There is a 1 in front of the point that is not stored."]] },
        ],
        idea,
        steps: [
          { title: "Write the bits and cut them", explain: `\`${bits[0]} ${bits.slice(1, 9)} ${man}\`` },
          { title: "Sign and exponent", explain: `The sign bit is ${bits[0]}: ${sign ? "negative" : "positive"}. The exponent is $${e} - 127 = ${e - 127}$.` },
          { title: "Put it together", explain: `With the 1 that is not stored: $1.${short}_2 \\times 2^{${e - 127}} = ${Math.abs(x)}$. So the number is **${x}**.` },
        ],
      };
    return {
      question: `Write **${x}** as an IEEE 754 number in single precision (32 bits).`,
      asks: [
        { label: "Exponent field, in binary", kind: "text", answer: bits.slice(1, 9), form: "00000000", slips: [[(e - 127 >= 0 ? e - 127 : 0).toString(2).padStart(8, "0"), "Add the bias, 127, before writing it down."]] },
        { label: "All 32 bits, in hexadecimal", kind: "text", answer: hex(bits), form: "00000000", slips: [[hex((sign ? "0" : "1") + bits.slice(1)), "The first bit is the sign: 1 is negative."], [hex(bits.slice(0, 9) + `1${short}`.padEnd(23, "0").slice(0, 23)), "The 1 in front of the point is not stored."]] },
      ],
      idea,
      steps: [
        { title: "Write it in binary", explain: `$${Math.abs(x)} = ${plain}_2$.` },
        { title: "Move the point behind the first 1", explain: `$${plain}_2 = 1.${short}_2 \\times 2^{${e - 127}}$.` },
        { title: "Exponent field", explain: `$${e - 127} + 127 = ${e}$, in binary \`${bits.slice(1, 9)}\`.` },
        { title: "Put the three parts together", explain: `Sign ${bits[0]}, exponent, then what follows the point, filled up with zeros:\n\n\`${bits[0]} ${bits.slice(1, 9)} ${man}\`\n\nIn groups of four that is **0x${hex(bits)}**.` },
      ],
    };
  },
};

/* ---------- pipelines ---------- */

const pipeline: Drill = {
  id: "pipelines",
  course,
  title: "Pipelines",
  about: "Cycle time, speedup and what stalls cost",
  make(luck, level) {
    const k = luck.int(4, 6), stages = Array.from({ length: k }, () => luck.int(6, 20) * 10), latch = luck.pick([0, 5, 10]), n = luck.pick([50, 100, 200, 500, 1000]);
    const cycle = Math.max(...stages) + latch, plain = sum(stages), branches = luck.pick([10, 15, 20, 25]), stall = luck.int(2, 3), cpi = 1 + (branches / 100) * stall;
    const t = (k + n - 1) * cycle, many = plain / (cycle * cpi);
    if (Math.max(...stages) > mean(stages) * 1.7) return null;
    const question = `A pipeline has ${k} stages that take **${stages.join(", ")} ps**.${latch ? ` The registers between them add **${latch} ps**.` : ""} Without the pipeline, an instruction takes the time of all stages together${latch ? ", without the registers" : ""}.`;
    const cycleAsk = { label: "Length of one cycle", kind: "number" as const, answer: cycle, unit: "ps", slips: [[round(mean(stages)), "The slowest stage sets the pace, not the average one."], ...(latch ? ([[cycle - latch, "The registers take time in every cycle as well."]] as Numbers) : [])] as Numbers };
    const pace = { title: "Cycle", explain: `The slowest stage takes ${Math.max(...stages)} ps${latch ? `, and the register ${latch} ps: $${Math.max(...stages)} + ${latch} = ${cycle}$ ps` : ". That is the length of a cycle"}.` };
    if (level < 3)
      return {
        question: `${question} **${n} instructions** run without any stalls.`,
        asks: [
          cycleAsk,
          { label: `Time for all ${n} instructions`, kind: "number", answer: t, unit: "ps", slips: [[n * cycle, `The first instruction needs ${k} cycles until it is through.`], [n * k * cycle, "The instructions overlap: from the first one on, one is finished in every cycle."]] },
          ...(level === 2 ? [{ label: "Speedup against no pipeline", kind: "number" as const, answer: (n * plain) / t, decimals: 2, slips: [[k, `${k} would be the best possible, if all stages took equally long.`]] as Numbers }] : []),
        ],
        idea: "The slowest stage sets the length of a cycle. The first instruction takes as many cycles as there are stages, each later one just one more.",
        steps: [
          pace,
          { title: "All instructions", explain: `$(${k} + ${n} - 1) \\times ${cycle} = ${group(t)}$ ps.` },
          ...(level === 2 ? [{ title: "Speedup", explain: `Without the pipeline: $${n} \\times ${plain} = ${group(n * plain)}$ ps. $${group(n * plain)} / ${group(t)} = ${round((n * plain) / t)}$.` }] : []),
        ],
      };
    return {
      question: `${question} **${branches} %** of the instructions are branches, and each of them costs **${stall} cycles** of stalls. Very many instructions run.`,
      asks: [
        cycleAsk,
        { label: "Cycles for each instruction, on average", kind: "number", answer: cpi, decimals: 2, slips: [[(branches / 100) * stall, "That is only what the stalls add. Every instruction takes one cycle anyway."]] },
        { label: "Speedup against no pipeline", kind: "number", answer: many, decimals: 2, slips: [[plain / cycle, "That is without the stalls."], [k / cpi, "That would be right if all stages took equally long."]] },
      ],
      idea: "With very many instructions, one is finished in every cycle, plus the stalls. Speedup is the old time for one instruction divided by the new.",
      steps: [pace, { title: "Stalls", explain: `$1 + ${branches / 100} \\times ${stall} = ${round(cpi)}$ cycles for each instruction.` }, { title: "Speedup", explain: `Without the pipeline ${plain} ps for each instruction, with it $${round(cpi)} \\times ${cycle} = ${round(cpi * cycle)}$ ps. $${plain} / ${round(cpi * cycle)} = ${round(many)}$.` }],
    };
  },
};

export const COA = [fields, trace, amat, ieee, pipeline];
