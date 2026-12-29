import { z } from "zod";
import type { Algorithm } from "./algorithms";

/**
 * The two sums of every system design course: how much traffic and storage a
 * service needs, and how available a chain of parts is. The model only reads
 * the numbers out of the question.
 */

const four = (x: number) => Number(x.toPrecision(4));
const table = (head: string[], rows: (string | number)[][]) => [`| ${head.join(" | ")} |`, `|${head.map(() => "---").join("|")}|`, ...rows.map((r) => `| ${r.join(" | ")} |`)].join("\n");
const WORDS: Record<string, number> = { two: 2, both: 2, pair: 2, twice: 2, double: 2, three: 3, triple: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
/** Every number of the question, those in words too. */
const allNumbers = (problem: string) => [
  ...(problem.replace(/(\d),(?=\d{3}(?!\d))/g, "$1").match(/\d+(?:\.\d+)?/g) ?? []).map(Number),
  ...(problem.toLowerCase().match(/[a-z]+/g) ?? []).flatMap((w) => WORDS[w] ?? []),
];

/** 3042000000000 as "3.042 × 10^12", 3858.02 as "3858". */
function plain(x: number): string {
  if (x === 0) return "0";
  if (x >= 1e6 || x < 1e-3) {
    const e = Math.floor(Math.log10(x) + 1e-9);
    const m = four(x / 10 ** e);
    return m === 1 ? `10^{${e}}` : `${m} \\times 10^{${e}}`;
  }
  return String(four(x));
}
function sized(bytes: number): string {
  const units = ["bytes", "KB", "MB", "GB", "TB", "PB", "EB"];
  const k = Math.min(units.length - 1, Math.max(0, Math.floor(Math.log10(Math.max(bytes, 1)) / 3 + 1e-9)));
  return `${four(bytes / 1000 ** k)} ${units[k]}`;
}

/* ---------- traffic and storage ---------- */

const SCALE = { one: 1, thousand: 1e3, million: 1e6, billion: 1e9 } as const;
const SCALE_WORD = { one: "(?!\\s*(?:k|m|b|thousand|million|billion)\\b)", thousand: "\\s*(?:k\\b|thousand)", million: "\\s*(?:m\\b|mn\\b|million)", billion: "\\s*(?:b\\b|bn\\b|billion)" } as const;
const BYTES = { bytes: 1, KB: 1e3, MB: 1e6, GB: 1e9 } as const;
const BYTES_WORD = { bytes: "(?:b\\b|bytes?)", KB: "(?:kb\\b|kilobytes?|kib\\b)", MB: "(?:mb\\b|megabytes?|mib\\b)", GB: "(?:gb\\b|gigabytes?|gib\\b)" } as const;
const Scale = z.enum(["one", "thousand", "million", "billion"]);
const Span = z.enum(["second", "minute", "hour", "day", "month", "year"]);

const Load = z.object({
  users: z.number().min(0).describe("How many users, when the question gives writes for each user. 0 when it gives the total of writes"),
  usersScale: Scale.describe("The word after that number"),
  writes: z.number().positive().describe("How many new things are written, uploaded, sent or created: in total, or by each user"),
  writesScale: Scale.describe("The word after that number"),
  per: Span.describe("The time in which that many are written"),
  reads: z.number().min(0).describe("The number of reads as the question writes it. 0 when it gives none"),
  readsAre: z.enum(["reads for each write", "reads by each user in that time", "all reads in that time", "not given"]),
  readsScale: Scale,
  size: z.number().min(0).describe("The size of one thing. 0 when the question gives none"),
  sizeUnit: z.enum(["bytes", "KB", "MB", "GB"]),
  keep: z.number().min(0).describe("How long everything is kept. 0 when the question does not say"),
  keepUnit: z.enum(["day", "month", "year"]),
  copies: z.number().int().min(1).max(20).describe("How many copies are stored. 1 when the question does not say"),
  peak: z.number().min(0).describe("How many times the average the peak is. 0 when the question does not say"),
});

const asksStorage = (t: string) => /\bstor(?:age|ed?)\b|\bdisk\b|\bdatabase size\b/i.test(t);
const asksBandwidth = (t: string) => /\bbandwidth\b|\bingress\b|\begress\b/i.test(t);

export const capacity: Algorithm<z.infer<typeof Load>> = {
  name: "an estimate of traffic and storage",
  schema: Load,
  run(q, problem) {
    const perRead = q.readsAre === "not given" || q.reads === 0 ? 0 : q.reads * SCALE[q.readsScale];
    if ((asksStorage(problem) && !(q.size && q.keep)) || (asksBandwidth(problem) && !q.size) || (/\bpeak\b/i.test(problem) && !q.peak)) return null;
    if (/\breads?\b|\bQPS\b.*\bread|\bredirect/i.test(problem) && !perRead) return null;
    if (q.readsAre === "reads by each user in that time" && !q.users) return null;
    const month = Number(/(\d{2})[- ]day month|\bmonth (?:of|has|=|is) (\d{2}) days/i.exec(problem)?.slice(1).find(Boolean) ?? 30);
    const year = /\b360\b/.test(problem) ? 360 : 365;
    const DAYS = { day: 1, month, year } as const;
    const SECONDS = { second: 1, minute: 60, hour: 3600, day: 86400, month: month * 86400, year: year * 86400 } as const;
    const users = q.users * SCALE[q.usersScale];
    const each = q.writes * SCALE[q.writesScale];
    const total = (users || 1) * each;
    const span = SECONDS[q.per];
    const w = total / span;
    const reads = q.readsAre === "reads for each write" ? total * perRead : q.readsAre === "reads by each user in that time" ? users * perRead : perRead;
    const r = reads / span;
    // 5 years of a monthly number are 60 months, not 1825 days over 30.
    const months = q.per === "month" && q.keepUnit !== "day" ? q.keep * (q.keepUnit === "year" ? 12 : 1) : 0;
    const years = q.per === "year" && q.keepUnit === "year" ? q.keep : 0;
    const spans = months || years || (q.keep * DAYS[q.keepUnit] * 86400) / span;
    const records = total * spans;
    const bytes = records * q.size * BYTES[q.sizeUnit] * q.copies;
    const each_ = q.size * BYTES[q.sizeUnit];
    const steps: { title: string; explain: string }[] = [];
    if (users) steps.push({ title: `Writes in one ${q.per}`, explain: `Every user counts: $${plain(users)} \\cdot ${plain(each)} = ${plain(total)}$ writes.` });
    steps.push({ title: "Writes per second", explain: `One ${q.per} has ${q.per === "month" ? `$${month} \\cdot 24 \\cdot 3600 = ` : q.per === "year" ? `$${year} \\cdot 24 \\cdot 3600 = ` : "$"}${plain(span)}$ seconds.\n\n$$\\frac{${plain(total)}}{${plain(span)}} = ${plain(w)}\\ \\text{writes per second}$$` });
    if (perRead)
      steps.push({
        title: "Reads per second",
        explain: q.readsAre === "reads for each write" ? `Every write is read $${plain(perRead)}$ times: $${plain(w)} \\cdot ${plain(perRead)} = ${plain(r)}$ reads per second.` : `$${users && q.readsAre !== "all reads in that time" ? `${plain(users)} \\cdot ${plain(perRead)} = ` : ""}${plain(reads)}$ reads in one ${q.per}, divided by $${plain(span)}$ seconds, is $${plain(r)}$ reads per second.`,
      });
    if (q.peak) steps.push({ title: "At the peak", explain: `The peak is ${q.peak} times the average: $${plain(w * q.peak)}$ writes${perRead ? ` and $${plain(r * q.peak)}$ reads` : ""} per second.` });
    if (q.size && q.keep)
      steps.push({
        title: "Storage",
        explain: `${q.keep} ${q.keepUnit}${q.keep === 1 ? "" : "s"} ${months ? `are $${spans}$ months` : `are $${plain(spans)}$ times one ${q.per}`}, so $${plain(total)} \\cdot ${plain(spans)} = ${plain(records)}$ records are kept.\n\n$$${plain(records)} \\cdot ${plain(each_)}\\ \\text{bytes}${q.copies > 1 ? ` \\cdot ${q.copies}\\ \\text{copies}` : ""} = ${plain(bytes)}\\ \\text{bytes}$$\n\nThat is ${sized(bytes)}, with 1 KB = 1000 bytes.`,
      });
    if (asksBandwidth(problem)) steps.push({ title: "Bandwidth", explain: `Coming in: $${plain(w)} \\cdot ${plain(each_)}$ bytes, which is ${sized(w * each_)} per second.${perRead ? ` Going out: $${plain(r)} \\cdot ${plain(each_)}$ bytes, which is ${sized(r * each_)} per second.` : ""}` });
    const answer = [
      `writes: **${four(w)} per second**`,
      perRead ? `reads: **${four(r)} per second**` : "",
      q.peak ? `at the peak: **${four(w * q.peak)} writes${perRead ? ` and ${four(r * q.peak)} reads` : ""} per second**` : "",
      q.size && q.keep ? `storage: **${sized(bytes)}**${q.copies > 1 ? ` with ${q.copies} copies` : ""}` : "",
      asksBandwidth(problem) ? `bandwidth: **${sized(w * each_)} per second in${perRead ? `, ${sized(r * each_)} per second out` : ""}**` : "",
    ].filter(Boolean);

    const text = problem.replace(/(\d),(?=\d{3}(?!\d))/g, "$1");
    const has = (n: number, after: string) => new RegExp(`(?<![\\d.])${String(n).replace(".", "\\.")}(?:\\.0+)?(?![\\d.]*\\d)${after}`, "i").test(text) || Object.entries(WORDS).some(([k, v]) => v === n && new RegExp(`\\b${k}${after}`, "i").test(text));
    const used = new Set([q.users, q.writes, q.reads, q.size, q.keep, q.copies, q.peak, month, year, 1, 12, 24, 60, 3600, 86400]);
    return {
      concept: "Turn everything into one unit of time first. Traffic is a number per second; storage is what comes in, times how long it is kept, times the size of one record.",
      givens: [
        ...(users ? [{ symbol: "users", value: `$${plain(users)}$`, meaning: "" }] : []),
        { symbol: "writes", value: `$${plain(each)}$ per ${q.per}`, meaning: users ? "by each user" : "in total" },
        ...(perRead ? [{ symbol: "reads", value: `$${plain(perRead)}$`, meaning: q.readsAre } ] : []),
        ...(q.size ? [{ symbol: "size", value: `${q.size} ${q.sizeUnit}`, meaning: "one record" }] : []),
        ...(q.keep ? [{ symbol: "kept", value: `${q.keep} ${q.keepUnit}${q.keep === 1 ? "" : "s"}`, meaning: q.copies > 1 ? `in ${q.copies} copies` : "" }] : []),
      ],
      steps,
      answer: `${answer.join("\n\n")}`,
      sure:
        allNumbers(text).every((n) => used.has(n)) &&
        (!q.users || has(q.users, SCALE_WORD[q.usersScale])) &&
        (q.writes === 1 || has(q.writes, SCALE_WORD[q.writesScale])) &&
        (!perRead || has(q.reads, SCALE_WORD[q.readsScale])) &&
        (!q.size || has(q.size, `[\\s-]*${BYTES_WORD[q.sizeUnit]}`)) &&
        (!q.keep || has(q.keep, `[\\s-]*${q.keepUnit}s?\\b`) || (q.keep === 1 && new RegExp(`\\b(?:a|one|per) ${q.keepUnit}\\b`, "i").test(text))) &&
        (q.copies === 1 ? !/\b(?:replica\w*|copies|replication)\b/i.test(text) : /\b(?:replica\w*|copies|replication|times)\b/i.test(text)) &&
        new RegExp(`\\b(?:per|a|an|each|every|/)\\s*${q.per}\\b|/\\s*${q.per}|\\b${{ second: "(?:per second|QPS)", minute: "RPM", hour: "hourly", day: "daily", month: "monthly", year: "yearly" }[q.per]}\\b`, "i").test(text) &&
        (q.readsAre !== "reads for each write" || /:|\bratio\b|\btimes\b|\bfor (?:each|every)\b|\bper write\b/i.test(text)),
    };
  },
};

/* ---------- availability ---------- */

const Chain = z.object({
  groups: z
    .array(
      z.object({
        name: z.string().max(40),
        members: z.array(z.number().positive().max(100)).min(1).max(12).describe("The availability of each copy, as the question writes it: two replicas of 99% are [99, 99]. A part that stands alone has one"),
        needed: z.number().int().min(1).describe("How many of these copies have to work. 1 when one is enough"),
      }),
    )
    .min(1)
    .max(10)
    .describe("The parts a request needs, one after the other. Copies that stand in for each other are one group"),
});

/** The chance that at least k of these parts work. */
function atLeast(k: number, up: number[]): number {
  let ways = [1];
  for (const p of up) ways = Array.from({ length: ways.length + 1 }, (_, n) => (ways[n] ?? 0) * (1 - p) + (n ? ways[n - 1] * p : 0));
  return ways.slice(k).reduce((a, b) => a + b, 0);
}

function lasting(minutes: number): string {
  if (minutes >= 2 * 1440) return `${four(minutes / 1440)} days`;
  if (minutes >= 60) return `${four(minutes / 60)} hours`;
  return minutes >= 1 ? `${four(minutes)} minutes` : `${four(minutes * 60)} seconds`;
}

export const availability: Algorithm<z.infer<typeof Chain>> = {
  name: "the availability of a system made of parts",
  schema: Chain,
  run({ groups }, problem) {
    // "0.999" and "99.9%" mean the same.
    const share = (x: number) => (x <= 1 ? x : x / 100);
    if (groups.some((g) => g.needed > g.members.length)) return null;
    const rows = groups.map((g) => ({ ...g, up: atLeast(g.needed, g.members.map(share)) }));
    const all = rows.reduce((a, g) => a * g.up, 1);
    const show = (x: number) => String(Number(x.toFixed(8)));
    const pct = (x: number) => `${Number((100 * x).toFixed(5))}%`;
    const span = (["year", "month", "week", "day"] as const).find((s) => new RegExp(`\\b(?:per|a|each|every|in|over|/)\\s*(?:one |\\d+[- ]day )?${s}|\\b${{ year: "annual|yearly", month: "monthly", week: "weekly", day: "daily" }[s]}\\b`, "i").test(problem)) ?? "year";
    const days = span === "month" ? Number(/\b(28|29|30|31)\b/.exec(problem)?.[1] ?? 30) : { year: /\b366\b/.test(problem) ? 366 : 365, week: 7, day: 1 }[span];
    const down = (1 - all) * days * 1440;
    const work = (g: (typeof rows)[number]) => {
      const p = g.members.map(share);
      if (p.length === 1) return `$${show(p[0])}$`;
      if (g.needed === 1) return `$1 - ${p.map((x) => `(1 - ${show(x)})`).join("")} = ${show(g.up)}$`;
      if (g.needed === p.length) return `$${p.map(show).join(" \\cdot ")} = ${show(g.up)}$`;
      return new Set(p).size === 1 ? `$\\sum_{k=${g.needed}}^{${p.length}} \\binom{${p.length}}{k} ${show(p[0])}^k (1 - ${show(p[0])})^{${p.length}-k} = ${show(g.up)}$` : `all ways with at least ${g.needed} working: $${show(g.up)}$`;
    };
    const wantsDown = /\bdown ?time\b|\bunavailab|\boutage/i.test(problem);

    const values = groups.flatMap((g) => g.members);
    const percents = [...problem.matchAll(/(\d+(?:\.\d+)?)\s*(?:%|percent)|(?<![\d.])(0?\.\d+)/gi)].map((m) => Number(m[1] ?? m[2]));
    const counts = new Set([...groups.flatMap((g) => [g.members.length, g.needed]), groups.length, 1, days, 365, 24, 60, 100]);
    const rest = allNumbers(problem.replace(/\d+(?:\.\d+)?\s*(?:%|percent)|(?<![\d.])0?\.\d+/gi, " "));
    const spare = groups.some((g) => g.members.length > 1);
    return {
      concept: "Parts that are all needed multiply. Copies that stand in for each other fail only when too many are down at once.",
      givens: groups.map((g) => ({ symbol: g.name.replace(/[$\\{}_^]/g, " ").trim() || "part", value: g.members.map((m) => pct(share(m))).join(", "), meaning: g.members.length > 1 ? `${g.needed} of ${g.members.length} must work` : "must work" })),
      steps: [
        { title: "Each part", explain: table(["Part", "Copies", "Needed", "Availability"], rows.map((g) => [g.name, g.members.length, g.needed, work(g)])) },
        { title: "The whole chain", explain: rows.length > 1 ? `A request needs every part, so multiply:\n\n$$${rows.map((g) => show(g.up)).join(" \\cdot ")} = ${show(all)}$$` : `There is only this one part: $${show(all)}$.` },
        ...(wantsDown ? [{ title: `Downtime per ${span}`, explain: `The system is down for the rest of the time: $(1 - ${show(all)}) \\cdot ${days} \\cdot 24 = ${four(down / 60)}$ hours${down < 60 || down >= 2880 ? `, which is ${lasting(down)}` : ""}.` }] : []),
        { title: "What this takes for granted", explain: spare ? "The copies fail independently, and switching over takes no time. In practice a bad release or a lost data centre takes them down together, so the real number is lower." : "The parts fail independently of each other." },
      ],
      answer: [`overall availability: **${pct(all)}** (${show(all)})`, wantsDown ? `downtime: **${lasting(down)} per ${span}**${down >= 2880 || down < 60 ? "" : ` (${four(down)} minutes)`}` : ""].filter(Boolean).join("\n\n"),
      sure:
        percents.length > 0 &&
        percents.every((p) => values.includes(p)) &&
        values.every((v) => percents.includes(v)) &&
        rest.every((n) => counts.has(n)) &&
        // How many copies there are has to be said, not guessed.
        groups.every((g) => g.members.length === 1 || rest.includes(g.members.length) || new Set(g.members).size === g.members.length) &&
        groups.every((g) => g.members.length === 1 || g.needed > 1 || /\b(?:one (?:is|being|of)|any|either|at least one|only one|redundan\w*|parallel|replica\w*|fail-?over|backup|standby|stand-?by)\b/i.test(problem)) &&
        (spare || !/\b(?:redundan\w*|in parallel|replicas?|backup|stand-?by|fail-?over|at least)\b/i.test(problem)),
    };
  },
};
