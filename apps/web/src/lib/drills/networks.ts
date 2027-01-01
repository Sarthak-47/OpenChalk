import { TEXTBOOK } from "../math/algorithms";
import { group, round, table, type Ask, type Drill, type Luck } from "./types";

const course = "Computer networks";
type Numbers = [number, string][];

/* ---------- subnets ---------- */

export const dotted = (n: number) => [24, 16, 8, 0].map((s) => Math.floor(n / 2 ** s) % 256).join(".");
const binary = (n: number, bits = 8) => n.toString(2).padStart(bits, "0");

const subnet: Drill = {
  id: "subnetting",
  course,
  title: "Subnets",
  about: "Network, broadcast, mask and hosts of an address",
  make(luck, level) {
    const prefix = level === 1 ? luck.int(25, 29) : level === 2 ? luck.int(18, 29) : luck.int(12, 23);
    const block = luck.pick([[10, luck.int(0, 255)], [172, luck.int(16, 31)], [192, 168]]);
    const ip = ((block[0] * 256 + block[1]) * 256 + luck.int(0, 255)) * 256 + luck.int(1, 254);
    const size = 2 ** (32 - prefix), net = ip - (ip % size), last = net + size - 1;
    if (ip === net || ip === last) return null;
    // The byte in which the prefix ends.
    const at = Math.min(3, Math.floor(prefix / 8)), step = 2 ** (8 * (at + 1) - prefix), part = (n: number) => Number(dotted(n).split(".")[at]), mask = 2 ** 32 - size;
    const word = ["first", "second", "third", "fourth"][at];
    return {
      question: `A computer has the address **${dotted(ip)}/${prefix}**.`,
      asks: [
        ...(level === 1 ? [] : [{ label: "Subnet mask", kind: "text" as const, answer: dotted(mask), form: "255.255.0.0" }]),
        { label: "Network address", kind: "text", answer: dotted(net), form: "0.0.0.0", slips: [[dotted(ip - (ip % 256)), `That is right for /24. Here the network takes ${prefix} bits.`], [dotted(net + 1), "That is the first host. The network address has only zeros in the host part."]] },
        { label: "Broadcast address", kind: "text", answer: dotted(last), form: "0.0.0.0", slips: [[dotted(last - 1), "That is the last host. The broadcast address has only ones in the host part."], [dotted(last + 1), "That is where the next network begins. One less."]] },
        { label: "Usable host addresses", kind: "number", answer: size - 2, slips: [[size, "Take two away: the network address and the broadcast address belong to no host."], [size - 1, "Two addresses are not for hosts: the network address and the broadcast address."]] },
      ],
      idea: "The mask splits the address. In the byte where it ends, networks begin at multiples of the block size.",
      steps: [
        { title: "Find the byte where the network part ends", explain: `/${prefix} ends in the ${word} byte. There the mask is \`${binary(part(mask))}\` = ${part(mask)}, so the mask is ${dotted(mask)}.` },
        { title: "Block size", explain: `$256 - ${part(mask)} = ${step}$. In the ${word} byte, networks begin at 0, ${step}${step * 2 < 256 ? `, ${step * 2}` : ""}${step * 3 < 256 ? `, ${step * 3}, …` : ""}` },
        { title: "Network address", explain: `The ${word} byte of the address is ${part(ip)}. The last multiple of ${step} not above it is ${part(net)}. Everything after that byte becomes 0: **${dotted(net)}**.` },
        { title: "Broadcast address", explain: `One less than where the next network begins: ${part(net)} + ${step} − 1 = ${part(last)}${at < 3 ? ", and everything after it 255" : ""}: **${dotted(last)}**.` },
        { title: "Hosts", explain: `There are $32 - ${prefix} = ${32 - prefix}$ host bits. $2^{${32 - prefix}} - 2 = ${group(size - 2)}$.` },
      ],
    };
  },
};

const vlsm: Drill = {
  id: "vlsm",
  course,
  title: "Dividing a block (VLSM)",
  about: "Give every department a subnet that is just large enough",
  make(luck, level) {
    const prefix = level === 1 ? 24 : level === 2 ? 23 : 22, n = level === 1 ? 3 : 4;
    const hosts = luck.shuffle([luck.int(65, 120), luck.int(33, 60), luck.int(15, 29), luck.int(5, 13), ...(level === 3 ? [luck.int(130, 250)] : [])].slice(0, level === 3 ? 5 : n));
    const network = `${luck.pick([`10.${luck.int(0, 255)}`, `172.${luck.int(16, 31)}`, "192.168"])}.${luck.int(0, 60) * 4}.0/${prefix}`;
    const names = hosts.map((_, i) => "ABCDE"[i]);
    const question = `The block **${network}** is divided among these departments, the largest first, with no gaps. Each one gets the smallest subnet that is large enough.\n\n${table(["Department", "Hosts"], hosts.map((h, i) => [names[i], h]))}`;
    const t = TEXTBOOK.vlsm.run({ network, hosts: hosts.map((h, i) => ({ name: names[i], hosts: h })) }, question);
    if (!t) return null;
    const start = network.split("/")[0].split(".").reduce((s, p) => s * 256 + Number(p), 0);
    let at = start;
    const got = new Map<string, string>();
    for (const i of hosts.map((_, k) => k).sort((a, b) => hosts[b] - hosts[a])) {
      let bits = 2;
      while (2 ** bits < hosts[i] + 2) bits++;
      got.set(names[i], `${dotted(at)}/${32 - bits}`);
      at += 2 ** bits;
    }
    const wanted = luck.some(names, level === 1 ? 2 : 3);
    return {
      question,
      asks: wanted.map((n): Ask => ({ label: `Subnet of ${n}`, kind: "text", answer: got.get(n)!, form: "0.0.0.0/0", slips: [[got.get(n)!.replace(/\d+$/, (p) => String(Number(p) + 1)), "That subnet is too small. Two addresses are not for hosts."], [got.get(n)!.replace(/\d+$/, (p) => String(Number(p) - 1)), "It fits, but a subnet half as large is enough."]] })),
      idea: t.concept,
      steps: t.steps,
    };
  },
};

/* ---------- finding errors ---------- */

/** What is left of the division, as whole numbers and not bit by bit. */
export function crcOf(data: string, generator: string): string {
  const r = generator.length - 1, g = BigInt(`0b${generator}`);
  let left = BigInt(`0b${data}`) << BigInt(r);
  for (let size = left.toString(2).length; left && size > r; size = left.toString(2).length) left ^= g << BigInt(size - r - 1);
  return left.toString(2).padStart(r, "0");
}

const crc: Drill = {
  id: "crc",
  course,
  title: "CRC",
  about: "Divide with XOR and find the check bits",
  make(luck, level) {
    const degree = [3, 4, 5][level - 1], n = [7, 9, 11][level - 1];
    const bits = (k: number) => Array.from({ length: k }, () => luck.int(0, 1)).join("");
    const data = `1${bits(n - 1)}`, generator = `1${bits(degree - 1)}1`;
    if (!generator.slice(1, -1).includes("1") || !data.slice(1).includes("1")) return null;
    const poly = [...generator].flatMap((b, i) => (b === "1" ? [degree - i] : [])).map((p) => (p === 0 ? "1" : p === 1 ? "x" : `x^${p}`)).join(" + ");
    const question = `The data **${data}** is sent with a CRC. The generator is ${level === 1 ? `**${generator}**` : `$${poly}$`}.`;
    const t = TEXTBOOK.crc.run({ data, generator }, question)!, rest = crcOf(data, generator);
    return {
      question,
      asks: [
        { label: "Check bits", kind: "text", answer: rest, form: "0".repeat(degree), slips: [[rest.replace(/^0+(?=.)/, ""), `The check always has ${degree} bits, as many as the degree of the generator. Keep the zeros in front.`]] },
        { label: "Bits that are sent", kind: "text", answer: data + rest, form: "0".repeat(n + degree), slips: [[data + "0".repeat(degree), "The zeros were only for dividing. The remainder takes their place."], [rest + data, "The check comes after the data."]] },
      ],
      idea: t.concept,
      steps: t.steps,
    };
  },
};

/** Even parity, the check bits at 1, 2, 4, 8. Position 1 is on the left. */
export function hamming(data: string): string {
  const word: number[] = [0];
  for (let i = 1, k = 0; k < data.length; i++) word.push(i & (i - 1) ? Number(data[k++]) : 0);
  for (let p = 1; p < word.length; p *= 2) word[p] = word.reduce((s, b, i) => s ^ (i & p && i !== p ? b : 0), 0);
  return word.slice(1).join("");
}

const hammingCode: Drill = {
  id: "hamming-code",
  course,
  title: "Hamming code",
  about: "Parity bits, and finding the bit that flipped",
  make(luck, level) {
    const n = level === 1 ? 4 : luck.int(7, 11), data = Array.from({ length: n }, () => luck.int(0, 1)).join("");
    if (!data.includes("1")) return null;
    const word = hamming(data), checks = [1, 2, 4, 8].filter((p) => p <= word.length);
    const covers = (p: number) => [...word].map((_, i) => i + 1).filter((i) => i & p);
    const rule = "Check bit $p$ looks after every position whose number in binary has the bit $p$ in it. With even parity, the ones in each such group are even.";
    if (level < 3)
      return {
        question: `Write the data **${data}** as a Hamming code with **even parity**. The positions are counted from 1, from the left, and the check bits are at 1, 2, 4${word.length >= 8 ? " and 8" : ""}.`,
        asks: [
          { label: "Number of check bits", kind: "number", answer: checks.length },
          { label: "Code word", kind: "text", answer: word, form: "0".repeat(word.length), slips: [[[...word].map((b, i) => (checks.includes(i + 1) ? String(1 - Number(b)) : b)).join(""), "That is odd parity. The ones in each group have to be even."]] },
        ],
        idea: rule,
        steps: [
          { title: "Leave room for the check bits", explain: table(["Position", ...[...word].map((_, i) => String(i + 1))], [["Bit", ...[...word].map((b, i) => (checks.includes(i + 1) ? `p${i + 1}` : b))]]) },
          { title: "Work out each check bit", explain: table(["Check bit", "Positions", "Data bits there", "Value"], checks.map((p) => [`p${p}`, covers(p).join(", "), covers(p).filter((i) => i !== p).map((i) => word[i - 1]).join(" "), word[p - 1]])) },
          { title: "Put them in", explain: `The code word is **${word}**.` },
        ],
      };
    const bad = luck.int(1, word.length), got = [...word].map((b, i) => (i + 1 === bad ? String(1 - Number(b)) : b)).join("");
    const odd = checks.filter((p) => bad & p);
    return {
      question: `This Hamming code word with **even parity** arrives: **${got}**. The positions are counted from 1, from the left, and the check bits are at 1, 2, 4 and 8. Exactly one bit has flipped on the way.`,
      asks: [
        { label: "Position of the wrong bit", kind: "number", answer: bad },
        { label: "The data that was sent", kind: "text", answer: data, form: "0".repeat(n), slips: [[word, "That is the whole corrected code word. Leave out the check bits."], [[...got].filter((_, i) => !checks.includes(i + 1)).join(""), "Correct the wrong bit first."]] },
      ],
      idea: `${rule} The groups that are odd add up to the position of the error.`,
      steps: [
        { title: "Count the ones in each group", explain: table(["Group", "Positions", "Bits", "Ones"], checks.map((p) => [`p${p}`, covers(p).join(", "), covers(p).map((i) => got[i - 1]).join(" "), `${covers(p).filter((i) => got[i - 1] === "1").length}, ${bad & p ? "**odd**" : "even"}`])) },
        { title: "Add up the odd groups", explain: `$${odd.join(" + ")}${odd.length > 1 ? ` = ${bad}` : ""}$: the bit at position **${bad}** is wrong. It has to be ${word[bad - 1]}.` },
        { title: "Take out the data", explain: `Corrected: ${word}. Without the positions ${checks.join(", ")}: **${data}**.` },
      ],
    };
  },
};

/* ---------- time on the line ---------- */

const delay: Drill = {
  id: "delays",
  course,
  title: "Delays on a link",
  about: "Transmission and propagation, with and without routers",
  make(luck, level) {
    const bytes = luck.pick([500, 1000, 1250, 1500, 2000]), mbps = luck.pick([1, 2, 5, 10, 100]), km = luck.pick([10, 50, 100, 200, 500, 1000, 2000]), speed = 2;
    const send = (bytes * 8) / (mbps * 1e6) * 1e3, travel = km / (speed * 1e5) * 1e3; // in ms
    const links = level === 1 ? 1 : luck.int(2, 4), packets = level === 3 ? luck.int(3, 10) : 1, one = links * (send + travel), all = one + (packets - 1) * send;
    const back = level === 1 ? [] : [`The path has **${links} links** like this one, with ${links - 1} router${links > 2 ? "s" : ""} between them that store each packet completely before they send it on.`];
    return {
      question: `A packet of **${group(bytes)} bytes** goes over a link of **${mbps} Mbps** that is **${group(km)} km** long. Signals travel at $2 \\times 10^8$ m/s. ${back.join("")}${packets > 1 ? ` **${packets} packets** of this size are sent one right after the other.` : ""} Waiting in queues and processing take no time. Use 1 Mbps = $10^6$ bits per second.`,
      asks: [
        { label: "Transmission delay on one link", kind: "number", answer: send, decimals: 3, unit: "ms", slips: [[send / 8, "The rate is in bits, the packet in bytes. Multiply by 8."], [travel, "That is the propagation delay. Transmission is the time to push all bits onto the link."]] },
        { label: "Propagation delay on one link", kind: "number", answer: travel, decimals: 3, unit: "ms", slips: [[send, "That is the transmission delay. Propagation is how long one bit is on the way."]] },
        { label: packets > 1 ? "Until the last packet has arrived" : level === 1 ? "Until the whole packet has arrived" : "From the first bit sent to the last bit received", kind: "number", answer: all, decimals: 3, unit: "ms", slips: [
          ...(links > 1 ? ([[send + links * travel + (packets - 1) * send, "Every router waits for the whole packet, so the transmission delay comes again on every link."]] as Numbers) : []),
          ...(packets > 1 ? ([[packets * one, "The packets do not wait for each other to arrive. The next one starts as soon as the first is on the line."], [one, "That is when the first packet has arrived."]] as Numbers) : []),
        ] },
      ],
      idea: "Transmission is size divided by rate: it depends on the packet. Propagation is distance divided by speed: it does not.",
      steps: [
        { title: "Transmission", explain: `$\\dfrac{${bytes} \\times 8 \\text{ bits}}{${mbps} \\times 10^6 \\text{ bits/s}} = ${round(send, 4)}$ ms.` },
        { title: "Propagation", explain: `$\\dfrac{${km} \\times 10^3 \\text{ m}}{2 \\times 10^8 \\text{ m/s}} = ${round(travel, 4)}$ ms.` },
        { title: links > 1 ? "The first packet" : "Together", explain: links > 1 ? `On each link both are needed: $${links} \\times (${round(send, 4)} + ${round(travel, 4)}) = ${round(one, 4)}$ ms.` : `$${round(send, 4)} + ${round(travel, 4)} = ${round(one, 4)}$ ms.` },
        ...(packets > 1 ? [{ title: "The others follow", explain: `They come in one after the other, ${round(send, 4)} ms apart: $${round(one, 4)} + ${packets - 1} \\times ${round(send, 4)} = ${round(all, 4)}$ ms.` }] : []),
      ],
    };
  },
};

const sliding: Drill = {
  id: "sliding-window",
  course,
  title: "Stop-and-wait and sliding windows",
  about: "How busy the link is, and how large a window should be",
  make(luck, level) {
    const bits = luck.pick([1000, 2000, 4000, 5000, 8000, 10_000]), kbps = luck.pick([64, 100, 200, 500, 1000, 2000]), tp = luck.pick([10, 15, 20, 25, 40, 50, 100, 250]);
    const tt = bits / kbps, a = tp / tt, cycle = tt + 2 * tp, most = Math.ceil(cycle / tt - 1e-9); // times in ms
    if (most < 3 || most > 120) return null;
    const w = level === 1 ? 1 : luck.pick([3, 4, 7, 8, 15]), use = Math.min(1, w / (1 + 2 * a)), seq = Math.ceil(Math.log2(most + 1) - 1e-9), sel = Math.ceil(Math.log2(2 * most) - 1e-9);
    const sure = level === 3 ? luck.pick(["Go-Back-N", "Selective Repeat"]) : "";
    return {
      question: `Frames of **${group(bits)} bits** are sent over a link of **${group(kbps)} kbps** with a one-way propagation delay of **${tp} ms**. Acknowledgements take no time to send, and nothing gets lost. ${level === 1 ? "The sender uses **stop-and-wait**." : `The sender uses a sliding window of **${w} frames**.`}`,
      asks: [
        { label: "Time to send one frame", kind: "number", answer: tt, decimals: 2, unit: "ms" },
        { label: "Share of the time in which the sender is sending", kind: "number", answer: use * 100, decimals: 2, unit: "%", slips: [
          [Math.min(1, w / (1 + a)) * 100, "The acknowledgement has to come back as well, so the propagation delay counts twice."],
          ...(w > 1 ? ([[100 / (1 + 2 * a), `That is stop-and-wait. Here ${w} frames go out before the sender has to wait.`]] as Numbers) : []),
          [use, "That is the fraction. The answer is wanted in percent."],
        ] },
        ...(level > 1 ? [{ label: "Smallest window that keeps the link busy", kind: "number" as const, answer: most, unit: "frames", slips: [[most - 1, "With that window the sender still has to wait for a moment. Round up."]] as Numbers }] : []),
        ...(level === 3 ? [{ label: `Bits for the sequence number with that window and ${sure}`, kind: "number" as const, answer: sure === "Go-Back-N" ? seq : sel, unit: "bits", slips: [[sure === "Go-Back-N" ? sel : seq, sure === "Go-Back-N" ? "Go-Back-N needs only one number more than the window." : "Selective Repeat needs twice as many numbers as the window."]] as Numbers }] : []),
      ],
      idea: "From the start of a frame until its acknowledgement is back, one transmission and two propagations go by. The window is how many frames are sent in that time.",
      steps: [
        { title: "Send one frame", explain: `$T_t = \\dfrac{${bits}}{${kbps} \\times 10^3} = ${round(tt, 3)}$ ms.` },
        { title: "One round", explain: `$T_t + 2 T_p = ${round(tt, 3)} + 2 \\times ${tp} = ${round(cycle, 3)}$ ms until the first acknowledgement is back.` },
        { title: "How busy", explain: w === 1 ? `$\\dfrac{${round(tt, 3)}}{${round(cycle, 3)}} = ${round(use * 100)}\\,\\%$.` : `$\\dfrac{${w} \\times ${round(tt, 3)}}{${round(cycle, 3)}} = ${round((w / (1 + 2 * a)) * 100)}\\,\\%$${use === 1 ? ". More than 100 % is not possible: the link is always busy" : ""}.` },
        ...(level > 1 ? [{ title: "The window that fills the link", explain: `$\\lceil ${round(cycle, 3)} / ${round(tt, 3)} \\rceil = ${most}$ frames.` }] : []),
        ...(level === 3 ? [{ title: "Sequence numbers", explain: sure === "Go-Back-N" ? `Go-Back-N needs at least $W + 1 = ${most + 1}$ numbers: $\\lceil \\log_2 ${most + 1} \\rceil = ${seq}$ bits.` : `Selective Repeat needs at least $2W = ${2 * most}$ numbers, or an old frame could be taken for a new one: $\\lceil \\log_2 ${2 * most} \\rceil = ${sel}$ bits.` }] : []),
      ],
    };
  },
};

/* ---------- TCP ---------- */

const tcp: Drill = {
  id: "tcp-congestion",
  course,
  title: "TCP congestion window",
  about: "Slow start, congestion avoidance, and what a loss does",
  make(luck, level) {
    const variant = luck.pick(["Reno", "Tahoe"] as const), limit = luck.pick([8, 16, 32]), rounds = [8, 12, 16][level - 1];
    const losses = level === 1 ? [] : [{ round: luck.int(6, 9), kind: luck.pick(["three duplicate ACKs", "timeout"] as const) }, ...(level === 3 ? [{ round: luck.int(12, 14), kind: luck.pick(["three duplicate ACKs", "timeout"] as const) }] : [])];
    let w = 1, s: number = limit;
    const windows: number[] = [], limits: number[] = [];
    for (let r = 1; r <= rounds; r++) {
      windows.push(w);
      limits.push(s);
      const lost = losses.find((l) => l.round === r);
      if (lost) {
        s = Math.max(2, w >> 1);
        w = lost.kind === "timeout" || variant === "Tahoe" ? 1 : s;
      } else w = w >= s ? w + 1 : Math.min(s, w * 2);
    }
    const question = `A **TCP ${variant}** connection begins with a congestion window of 1 MSS and a threshold (ssthresh) of **${limit} MSS**. ${losses.length ? `There ${losses.length > 1 ? "are losses" : "is a loss"}: ${losses.map((l) => `**${l.kind}** in round **${l.round}**`).join(" and ")}. ` : "Nothing gets lost. "}Halves are rounded down.`;
    const t = TEXTBOOK.tcp.run({ variant, cwnd: 1, ssthresh: limit, rounds, losses }, question)!;
    return {
      question,
      asks: [
        { label: `Congestion window in round ${rounds}`, kind: "number", answer: windows[rounds - 1], unit: "MSS", slips: [[2 ** (rounds - 1), "It doubles only until it reaches the threshold."]] },
        ...(level > 1 ? [{ label: `Threshold (ssthresh) in round ${rounds}`, kind: "number" as const, answer: limits[rounds - 1], unit: "MSS", slips: [[limit, "A loss sets the threshold to half of the window."]] as Numbers }] : [{ label: "First round of congestion avoidance", kind: "number" as const, answer: Math.log2(limit) + 1 }]),
      ],
      idea: t.concept,
      steps: t.steps,
    };
  },
};

/* ---------- routing ---------- */

/** A connected graph that is neither a line nor a web. */
export function drawGraph(luck: Luck, nodes: string[], extra: number, high: number): [string, string, number][] {
  const edges: [string, string, number][] = [], seen = new Set<string>();
  const add = (a: number, b: number) => {
    const [i, j] = a < b ? [a, b] : [b, a];
    if (i === j || seen.has(`${i},${j}`)) return false;
    seen.add(`${i},${j}`);
    edges.push([nodes[i], nodes[j], luck.int(1, high)]);
    return true;
  };
  for (let i = 1; i < nodes.length; i++) add(i, luck.int(Math.max(0, i - 2), i - 1));
  for (let k = 0, tries = 0; k < extra && tries < 50; tries++) if (add(luck.int(0, nodes.length - 1), luck.int(0, nodes.length - 1))) k++;
  return edges.sort((a, b) => (a[0] + a[1]).localeCompare(b[0] + b[1]));
}

/** Every pair at once (Floyd and Warshall), and how many shortest ways there are to each. */
export function shortest(nodes: string[], edges: [string, string, number][]): Map<string, number> {
  const d = new Map<string, number>(), key = (a: string, b: string) => a + b, at = (a: string, b: string) => d.get(key(a, b)) ?? Infinity;
  nodes.forEach((n) => d.set(key(n, n), 0));
  edges.forEach(([a, b, w]) => [key(a, b), key(b, a)].forEach((k) => d.set(k, Math.min(w, d.get(k) ?? Infinity))));
  for (const k of nodes) for (const a of nodes) for (const b of nodes) if (at(a, k) + at(k, b) < at(a, b)) d.set(key(a, b), at(a, k) + at(k, b));
  return d;
}

const routing: Drill = {
  id: "shortest-paths",
  course,
  title: "Shortest paths (Dijkstra)",
  about: "Link-state routing: distances, the path and the order",
  make(luck, level) {
    const nodes = [..."ABCDEFGH"].slice(0, [5, 6, 7][level - 1]), edges = drawGraph(luck, nodes, [2, 4, 5][level - 1], 9), from = "A", to = nodes.at(-1)!;
    const d = shortest(nodes, edges), total = d.get(from + to)!, next = (a: string) => edges.flatMap(([x, y, w]) => (x === a ? [[y, w] as const] : y === a ? [[x, w] as const] : []));
    const ways = (at: string): string[] => (at === from ? [from] : next(at).filter(([p, w]) => d.get(from + p)! + w === d.get(from + at)).flatMap(([p]) => ways(p).map((s) => s + at)));
    // One shortest path only, over more than one link, and no two nodes equally far: then the order is clear as well.
    const far = nodes.map((n) => d.get(from + n)!), paths = ways(to);
    if (paths.length !== 1 || paths[0].length < 3 || new Set(far).size !== nodes.length) return null;
    const question = `A router at **${from}** runs Dijkstra's algorithm on this network. Each link costs the same in both directions.`;
    const t = TEXTBOOK.dijkstra.run({ directed: false, edges: edges.map(([a, b, w]) => ({ from: a, to: b, weight: w })), source: from, target: to }, question)!;
    const order = [...nodes].sort((a, b) => d.get(from + a)! - d.get(from + b)!).join(" "), figure = { kind: "graph" as const, nodes, edges };
    return {
      question,
      figure,
      asks: [
        { label: `Distance from ${from} to ${to}`, kind: "number", answer: total, slips: [[next(from).find(([n]) => n === to)?.[1] ?? total, "That is the direct link. A way round is shorter."]] },
        { label: `Shortest path from ${from} to ${to}`, kind: "text", answer: [...paths[0]].join(" "), form: "A B C", compare: "loose" },
        ...(level > 1 ? [{ label: "Order in which the nodes are settled", kind: "text" as const, answer: order, form: nodes.join(" "), compare: "loose" as const }] : []),
      ],
      idea: t.concept,
      steps: t.steps.map((s, i) => (i === t.steps.length - 1 ? { ...s, figure: { ...figure, strong: [...paths[0]].slice(1).map((n, k): [string, string] => [paths[0][k], n]) } } : s)),
    };
  },
};

export const NETWORKS = [subnet, vlsm, crc, hammingCode, delay, sliding, tcp, routing];
