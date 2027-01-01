import { coveredBy, shortestSum, termText } from "./logic";
import { table, type Ask, type Drill } from "./types";

const course = "Digital logic";
type Numbers = [number, string][];

const kmap: Drill = {
  id: "k-map",
  course,
  title: "Karnaugh maps",
  about: "Find the shortest sum of products. Any right form counts",
  make(luck, level) {
    const names = level === 1 ? "ABC" : "ABCD", n = names.length, all = Array.from({ length: 2 ** n }, (_, i) => i);
    const ones = luck.some(all, luck.int(n === 3 ? 3 : 6, n === 3 ? 5 : 10)), any = level === 3 ? luck.some(all.filter((x) => !ones.includes(x)), luck.int(2, 3)) : [];
    const s = shortestSum(ones, any, n);
    if (s.terms.length < 2 || s.terms.length > 4 || s.letters > (n === 3 ? 5 : 9) || s.terms.every((t) => coveredBy(t, n).length === 1)) return null;
    const answer = s.terms.map((t) => termText(t, names)).join(" + "), gray = [0, 1, 3, 2], rows = n === 3 ? [0, 1] : gray;
    const cell = (r: number, c: number) => { const m = r * 4 + c; return `${ones.includes(m) ? "**1**" : any.includes(m) ? "x" : "0"}`; };
    const bin = (x: number, k: number) => x.toString(2).padStart(k, "0");
    const map = table([n === 3 ? "A \\ BC" : "AB \\ CD", ...gray.map((c) => bin(c, 2))], rows.map((r) => [`**${bin(r, n - 2)}**`, ...gray.map((c) => cell(r, c))]));
    return {
      question: `Simplify to the shortest sum of products. **A** is the highest bit.\n\n$F(${[...names].join(", ")}) = \\sum m(${ones.join(", ")})${any.length ? ` + d(${any.join(", ")})` : ""}$${any.length ? "\n\nThe ones after the d never occur, so they may be 0 or 1." : ""}`,
      asks: [
        { label: "F =", kind: "logic", answer, names, ones, any, letters: s.letters },
        ...(level > 1 ? [{ label: "Number of prime implicants", kind: "number" as const, answer: s.all.length, slips: [[s.terms.length, "Those are the groups that are needed. Count every group that cannot be made larger."], [s.essential.length, "Those are only the essential ones."]] as Numbers }] : []),
      ],
      idea: "Put the ones into the map and cover them with groups of 1, 2, 4 or 8, each as large as possible. The edges are neighbours too. A letter that changes within a group drops out.",
      steps: [
        { title: "Fill in the map", explain: `The columns go 00, 01, 11, 10, so that neighbours differ in one letter.\n\n${map}` },
        { title: "Groups that cannot be made larger", explain: table(["Group", "Product", "Essential"], s.all.map((t) => [coveredBy(t, n).join(", "), termText(t, names), s.essential.includes(t) ? `yes, only one with ${ones.find((m) => s.all.filter((u) => coveredBy(u, n).includes(m)).length === 1 && coveredBy(t, n).includes(m))}` : "no"])) + `\n\nEach of these is a prime implicant: ${s.all.length} in all.` },
        { title: "Cover every 1", explain: `${s.essential.length ? "Take the essential groups first. " : "No group is essential here. "}${s.essential.length === s.terms.length ? "They cover everything" : "For what is left, take as few and as large groups as possible"}: **F = ${answer}**, with ${s.letters} letters.` },
      ],
    };
  },
};

const bases: Drill = {
  id: "number-bases",
  course,
  title: "Number bases",
  about: "Binary, octal, hexadecimal and decimal",
  make(luck, level) {
    const n = level === 1 ? luck.int(20, 255) : luck.int(300, 4095), part = level === 3 ? luck.int(1, 15) / 16 : 0, x = n + part;
    const from = luck.pick(level === 1 ? [10, 2] : [10, 16, 8]), to = luck.shuffle([2, 8, 10, 16].filter((b) => b !== from)).slice(0, 2), name: Record<number, string> = { 2: "binary", 8: "octal", 10: "decimal", 16: "hexadecimal" };
    const show = (b: number) => x.toString(b).toUpperCase();
    const ask = (b: number): Ask => (b === 10 ? { label: "In decimal", kind: "number", answer: x, decimals: part ? 4 : undefined } : { label: `In ${name[b]}`, kind: "text", answer: show(b), form: "0" });
    const divide = (b: number) => {
      const rows: (string | number)[][] = [];
      for (let v = n; v > 0; v = Math.floor(v / b)) rows.push([v, Math.floor(v / b), (v % b).toString(b).toUpperCase()]);
      return table([`Number`, `Divided by ${b}`, "Remainder"], rows);
    };
    const weigh = [...show(from).split(".")[0]].map((d, i, a) => `${parseInt(d, from)} \\times ${from}^{${a.length - 1 - i}}`).join(" + ");
    const b0 = to.find((b) => b !== 10)!;
    return {
      question: `Convert $(${show(from)})_{${from}}$ to ${to.map((b) => name[b]).join(" and ")}.`,
      asks: to.map(ask),
      idea: "To decimal: weigh each digit by its place. From decimal: divide again and again and read the remainders from the last to the first. Between binary, octal and hexadecimal: group the bits by three or four, from the point outwards.",
      steps: [
        ...(from === 10 ? [] : [{ title: "To decimal", explain: `$${weigh} = ${n}$${part ? `, and after the point ${[...show(from).split(".")[1]].map((d, i) => `$${parseInt(d, from)} \\times ${from}^{-${i + 1}}$`).join(" + ")} = ${part}` : ""}.` }]),
        { title: `To ${name[b0]}`, explain: `${divide(b0)}\n\nFrom the last to the first: **${n.toString(b0).toUpperCase()}**.${part ? ` After the point, multiply by ${b0} and take the whole parts: ${part} gives .${part.toString(b0).toUpperCase().split(".")[1]}.` : ""}` },
        { title: "The other way to write it", explain: to.concat(from).filter((b) => b !== b0).map((b) => `${name[b]}: **${show(b)}**`).join(", ") + `. In binary it is ${show(2)}.` },
      ],
    };
  },
};

/** The bits a register of this size holds, and what they mean. */
export const twos = (x: number, bits: number) => ((x % 2 ** bits) + 2 ** bits) % 2 ** bits;
const signed = (v: number, bits: number) => (v >= 2 ** (bits - 1) ? v - 2 ** bits : v);

const complement: Drill = {
  id: "twos-complement",
  course,
  title: "Two's complement",
  about: "Negative numbers, adding them, and overflow",
  make(luck, level) {
    const bits = level === 1 ? 6 : 8, half = 2 ** (bits - 1), a = luck.int(-half + 1, half - 1), b = luck.int(-half + 1, half - 1), show = (x: number) => twos(x, bits).toString(2).padStart(bits, "0");
    if (!a || !b || (level === 1 && a > 0) || a === b) return null;
    const out = signed(twos(a + b, bits), bits), over = out !== a + b, carry = twos(a, bits) + twos(b, bits) >= 2 ** bits;
    const flipped = (x: number) => (2 ** bits - 1 - Math.abs(x)).toString(2).padStart(bits, "0"), make = (x: number) => (x > 0 ? `${x} = ${show(x)}` : `${-x} is ${(-x).toString(2).padStart(bits, "0")}. Turn every bit round: ${flipped(x)}. Add 1: **${show(x)}**`);
    if (level === 1)
      return {
        question: `Write **${a}** in two's complement with **${bits} bits**.`,
        asks: [
          { label: "Two's complement", kind: "text", answer: show(a), form: "0".repeat(bits), slips: [[flipped(a), "That is one's complement. Add 1."], [`1${(-a).toString(2).padStart(bits - 1, "0")}`, "That is sign and magnitude. Turn the bits round and add 1."]] },
          { label: `Smallest number that fits into ${bits} bits`, kind: "number", answer: -half, slips: [[-half + 1, "There is one negative number more than there are positive ones."]] },
        ],
        idea: "For a negative number: write it without the sign, turn every bit round, add 1.",
        steps: [{ title: "Turn it round and add 1", explain: `${make(a)}.` }, { title: "Check", explain: `The first bit counts as $-${half}$: $-${half} + ${twos(a, bits) - half} = ${a}$.` }, { title: "Range", explain: `With ${bits} bits, from $-2^{${bits - 1}} = -${half}$ to $2^{${bits - 1}} - 1 = ${half - 1}$.` }],
      };
    if (level === 3 && over && luck.next() < 0.2) return null;
    return {
      question: `A register has **${bits} bits** and keeps numbers in two's complement. It adds **${a}** and **${b}**.`,
      asks: [
        { label: `${a} in two's complement`, kind: "text", answer: show(a), form: "0".repeat(bits) },
        { label: "Bits of the sum in the register", kind: "text", answer: show(a + b), form: "0".repeat(bits) },
        { label: "The sum as the register reads it", kind: "number", answer: out, slips: [[a + b, `That is the right sum, but it does not fit: ${bits} bits go from ${-half} to ${half - 1}.`], [twos(a + b, bits), "The first bit counts as negative."]] },
        { label: "Overflow?", kind: "choice", options: ["yes", "no"], answer: over ? "yes" : "no", slips: [["yes", carry ? "A carry out of the last place is no overflow. Two numbers with different signs, or a sum with their sign, are fine." : "The sum fits."], ["no", "Two numbers of the same sign gave a sum with the other sign."]] },
      ],
      idea: "Add the bits and drop the carry at the end. It is an overflow exactly when two numbers of the same sign give a sum with the other sign.",
      steps: [
        { title: "Both numbers in bits", explain: `${make(a)}.\n\n${make(b)}.` },
        { title: "Add", explain: `\`\`\`\n  ${show(a)}\n+ ${show(b)}\n= ${carry ? "1" : " "}${show(a + b)}\n\`\`\`\n\n${carry ? "The 1 that is carried out does not fit and is dropped." : "Nothing is carried out."}` },
        { title: "Read the result", explain: `\`${show(a + b)}\` is **${out}**. ${over ? `The right sum would be ${a + b}, which ${bits} bits cannot hold: **overflow**.` : `That is ${a} + ${b < 0 ? `(${b})` : b}: **no overflow**.`}` },
      ],
    };
  },
};

export const DIGITAL = [kmap, bases, complement];
