import type { Ask, Verdict } from "./types";

/** Boolean formulas: reading them, and the shortest sum of products. */

type Node = (row: number) => boolean;
export interface Formula {
  value: Node;
  letters: number;
}

/** A'B + C(D + E'), also with !, ~, ·, &, |, ^, AND, OR, NOT and letters with a bar. The first name is the highest bit. */
export function readFormula(text: string, names: string): Formula | null {
  const src = text
    .replace(/\bAND\b/gi, "*").replace(/\bXOR\b/gi, "^").replace(/\bOR\b/gi, "+").replace(/\bNOT\b/gi, "!")
    .normalize("NFD").replace(/[\u0304\u0305]|[’′`´]/g, "'").replace(/[·∧&×.]+/g, "*").replace(/[∨|]+/g, "+").replace(/[¬~]/g, "!").replace(/⊕/g, "^").replace(/\s+/g, "").toUpperCase();
  let i = 0, letters = 0;
  const bit = (at: number): Node => (row) => Boolean((row >> (names.length - 1 - at)) & 1);
  const sum = (): Node | null => {
    let a = product();
    while (a && (src[i] === "+" || src[i] === "^")) {
      const x = src[i++] === "^", l: Node = a, r = product();
      a = r && (x ? (v) => l(v) !== r(v) : (v) => l(v) || r(v));
    }
    return a;
  };
  const product = (): Node | null => {
    let a = factor();
    while (a && i < src.length && !"+^)".includes(src[i])) {
      if (src[i] === "*") i++;
      const l: Node = a, r = factor();
      a = r && ((v) => l(v) && r(v));
    }
    return a;
  };
  const factor = (): Node | null => {
    let a: Node | null;
    const c = src[i++];
    if (c === "!") {
      const x = factor();
      return x && ((v) => !x(v));
    }
    if (c === "(") {
      a = sum();
      if (src[i++] !== ")") return null;
    } else if (c === "0" || c === "1") a = () => c === "1";
    else {
      const at = c ? names.indexOf(c) : -1;
      if (at < 0) return null;
      letters++;
      a = bit(at);
    }
    while (a && src[i] === "'") {
      i++;
      const x: Node = a;
      a = (v) => !x(v);
    }
    return a;
  };
  const value = src ? sum() : null;
  return value && i === src.length ? { value, letters } : null;
}

/** A product: `mask` says which letters are in it, `bits` how they have to be. */
export interface Term { mask: number; bits: number }
const covers = (t: Term, row: number) => (row & t.mask) === t.bits;
const ones = (n: number): number => (n ? (n & 1) + ones(n >> 1) : 0);

/** The products that cannot be made shorter, after Quine and McCluskey. */
export function primes(minterms: number[], any: number[], n: number): Term[] {
  const allowed = new Set([...minterms, ...any]), full = 2 ** n - 1, all: Term[] = [];
  for (let mask = 0; mask <= full; mask++) for (let bits = mask; ; bits = (bits - 1) & mask) {
    if (Array.from({ length: full + 1 }, (_, r) => r).every((r) => !covers({ mask, bits }, r) || allowed.has(r))) all.push({ mask, bits });
    if (!bits) break;
  }
  return all.filter((t) => minterms.some((m) => covers(t, m)) && !all.some((u) => u.mask !== t.mask && (u.mask & t.mask) === u.mask && (t.bits & u.mask) === u.bits));
}

/** Fewest products, then fewest letters. */
export function shortestSum(minterms: number[], any: number[], n: number): { terms: Term[]; letters: number; essential: Term[]; all: Term[] } {
  const all = primes(minterms, any, n), cost = (ts: Term[]) => ts.length * 100 + ts.reduce((s, t) => s + ones(t.mask), 0);
  const essential = all.filter((t) => minterms.some((m) => covers(t, m) && all.filter((u) => covers(u, m)).length === 1));
  let best: Term[] = [], found = false;
  const go = (chosen: Term[]) => {
    if (found && cost(chosen) >= cost(best)) return;
    const open = minterms.find((m) => !chosen.some((t) => covers(t, m)));
    if (open === undefined) [best, found] = [chosen, true];
    else for (const t of all) if (covers(t, open)) go([...chosen, t]);
  };
  go(essential);
  return { terms: best, letters: best.reduce((s, t) => s + ones(t.mask), 0), essential, all };
}

export const termText = (t: Term, names: string) => [...names].map((c, i) => { const b = 1 << (names.length - 1 - i); return t.mask & b ? (t.bits & b ? c : `${c}'`) : ""; }).join("") || "1";
export const coveredBy = (t: Term, n: number) => Array.from({ length: 2 ** n }, (_, r) => r).filter((r) => covers(t, r));

export function markLogic(ask: Extract<Ask, { kind: "logic" }>, typed: string): Verdict {
  const f = readFormula(typed.replace(/^\s*(?:F|Y|Z)\s*(?:\([^)]*\))?\s*=/i, ""), ask.names);
  if (!f) return { state: "unreadable", why: `Write it with the letters ${[...ask.names].join(", ")}, like A'B + C. The mark ' means not.` };
  for (let r = 0; r < 2 ** ask.names.length; r++) {
    if (ask.any.includes(r)) continue;
    const want = ask.ones.includes(r);
    if (f.value(r) !== want) return { state: "wrong", why: `For ${[...ask.names].map((c, i) => `${c} = ${(r >> (ask.names.length - 1 - i)) & 1}`).join(", ")} (number ${r}) it gives ${want ? 0 : 1}, and it should be ${want ? 1 : 0}.` };
  }
  return f.letters > ask.letters ? { state: "wrong", why: `It is the right function, but a shorter form exists: ${ask.letters} letters are enough, yours has ${f.letters}.` } : { state: "right" };
}
