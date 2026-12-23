import { create, all, type MathJsInstance, type Unit } from "mathjs";

/**
 * Numbers are computed, not guessed. Every numeric step the tutor shows is
 * re-evaluated here (with units) and compared with the value it claims.
 * Symbolic checks (is this expression equal to that one?) go to SymPy in the
 * OpenChalk engine when it is running; see lib/math/engine.ts.
 */

const math: MathJsInstance = create(all, { number: "number", precision: 14 });

// Evaluating untrusted expressions: remove functions that could reach outside
// the maths sandbox or redefine the parser.
const blocked = ["import", "createUnit", "evaluate", "parse", "simplify", "derivative", "resolve", "compile", "chain"];
const safeParse = math.parse.bind(math);
math.import(Object.fromEntries(blocked.map((name) => [name, () => { throw new Error(`${name} is disabled`); }])), { override: true });

export interface Quantity {
  value: number;
  /** Unit string in SI base form, or "" when dimensionless. */
  unit: string;
}

/** Common ways students and models write things that mathjs does not parse. */
export function normalizeExpr(expr: string): string {
  return expr
    .replace(/×|·/g, "*")
    .replace(/÷/g, "/")
    .replace(/−/g, "-")
    .replace(/\^\s*\(/g, "^(")
    .replace(/(\d)\s*[xX]\s*10\^/g, "$1e")
    .replace(/(\d)e\(?(-?\d+)\)?/g, "$1e$2")
    .replace(/[Ω\u2126]/g, "ohm")
    .replace(/°C/g, "degC")
    .replace(/°/g, "deg")
    .replace(/µ/g, "u")
    .replace(/\bsqrt\b/g, "sqrt")
    .trim();
}

/** Only plain numbers, units and these functions. Lists and ranges can eat all memory. */
const SCALAR = new Set("sqrt cbrt nthRoot exp log log2 log10 ln sin cos tan asin acos atan atan2 sinh cosh tanh sec csc cot abs sign pow max min round floor ceil factorial gamma erf hypot to".split(" "));

function parseScalar(expr: string) {
  const node = safeParse(normalizeExpr(expr).replace(/\bln\b/g, "log"));
  node.traverse((n) => {
    const kind = n.type;
    const name = kind === "FunctionNode" ? String((n as unknown as { fn: { name?: string } }).fn.name ?? "") : "";
    if (kind === "FunctionNode" ? !SCALAR.has(name) : !["ConstantNode", "SymbolNode", "OperatorNode", "ParenthesisNode"].includes(kind)) throw new Error(name ? `${name} is not available` : "Only plain numbers and units");
  });
  return node;
}

export function evaluateQuantity(expr: string): Quantity {
  if (expr.length > 400) throw new Error("Expression too long");
  return toQuantity(parseScalar(expr).compile().evaluate());
}

function toQuantity(result: unknown): Quantity {
  if (typeof result === "number") return { value: result, unit: "" };
  if (result && typeof result === "object" && "toSI" in result) {
    const si = (result as Unit).toSI();
    const value = si.toNumber();
    const unit = si.formatUnits();
    return { value, unit };
  }
  throw new Error("Not a number");
}

/** LaTeX a student or model might write, as an ordinary calculator expression. */
export function latexToPlain(latex: string): string {
  let s = latex.replace(/\$|\\(?:left|right|displaystyle|,|;|!|:|quad|qquad|limits)(?![a-zA-Z])|\\ /g, " ");
  s = s.replace(/\\(?:text|mathrm|mathbf|operatorname|textbf|boldsymbol)\{([^{}]*)\}/g, " $1 ").replace(/\\boxed\{([\s\S]*)\}/, "$1");
  for (let i = 0; i < 8; i++) {
    const next = s
      .replace(/\\[dt]?frac\{([^{}]*)\}\{([^{}]*)\}/g, "(($1)/($2))")
      .replace(/\\[dt]?frac(\d)(\d)/g, "($1/$2)")
      .replace(/\\sqrt\[([^\]]*)\]\{([^{}]*)\}/g, "nthRoot($2, $1)")
      .replace(/\\sqrt\{([^{}]*)\}/g, "sqrt($1)")
      .replace(/\^\{([^{}]*)\}/g, "^($1)")
      .replace(/_\{([^{}]*)\}/g, (_, k: string) => `_${k.replace(/\W/g, "")}`);
    if (next === s) break;
    s = next;
  }
  return s
    .replace(/\\(?:cdot|times|ast)/g, "*")
    .replace(/\\div/g, "/")
    .replace(/\\(?:approx|simeq)|≈/g, "=")
    .replace(/\\pi|π/g, "pi")
    .replace(/\\%/g, "%")
    .replace(/\\Omega/g, "ohm")
    .replace(/\\([a-zA-Z]+)/g, "$1")
    .replace(/[{}]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const WORDS = /[A-Za-z]{3,}/g;

/** An expression in symbols, such as w*L^2/8, rather than a value or a sentence. */
export function isFormula(plain: string): boolean {
  const right = plain.includes("=") ? plain.slice(plain.lastIndexOf("=") + 1) : plain;
  const words = (right.match(WORDS) ?? []).filter((w) => !SCALAR.has(w) && !/^(?:pi|ohm|kohm|deg|rad|theta|alpha|beta|gamma|lambda|omega|sigma|mu|rho|eta|phi|tau|epsilon)$/.test(w));
  if (words.length >= 2) return false;
  // One number then a unit is a value: "3 mA", "9.81 m/s^2".
  if (/^\s*(?:about|around|approximately)?\s*[-+]?[\d.]+(?:e[-+]?\d+)?\s*(?:[A-Za-zµΩ%°]+[\d^/*A-Za-zµΩ() -]*)?\.?\s*$/.test(right)) return /^\s*[-+]?[\d.]+\s*\*/.test(right);
  return /[A-Za-z]/.test(right) && (/[*/^+]|sqrt|\(/.test(right) || /^\s*-?\s*[A-Za-z]\w*\s*$/.test(right));
}

/** Every value in an answer such as "λ₁ = 5, λ₂ = 2" or a LaTeX matrix, in order. */
export function numbersIn(text: string): number[] {
  const parts = text
    .replace(/\\(?:begin|end)\{[^}]*\}(?:\{[^}]*\})?/g, ",")
    .replace(/\\\\|&|\\q?quad|\\;|\n|;/g, ",")
    .replace(/_\{[^{}]*\}|_\w/g, "")
    .replace(/\$|\\[()[\]]/g, " ")
    .split(/,(?!\d{3}\b(?!\.))|\band\b|\\text\{\s*and\s*\}|\[|\]/);
  const out: number[] = [];
  for (const part of parts) {
    if (!/\d|pi|sqrt/.test(part)) continue;
    // "6/7 ≈ 0.857" says the same thing twice.
    const side = latexToPlain(part).split("=").map((x) => x.trim()).filter(Boolean);
    let value: number | null = null;
    for (const s of side.reverse()) {
      try {
        value = evaluateQuantity(s.replace(/(\d)\s*%/g, "$1/100")).value;
        break;
      } catch {
        /* a name or words */
      }
    }
    if (value !== null) out.push(value);
    else for (const m of side.join(" ").matchAll(/(?<![\w.])-?\d+(?:\.\d+)?(?:e-?\d+)?/g)) out.push(Number(m[0]));
  }
  return out;
}

/**
 * Check the arithmetic inside an equation such as "I = 12/4000 = 0.003": every
 * part that is only numbers must equal the next. Null when there is none.
 */
export function checkEquation(latex: string): { ok: boolean; reason?: string } | null {
  if (/\\(?:begin|int|sum|prod|lim|pm|neq|ne\b|le|ge|to|in\b)|[<>≤≥≠|]/.test(latex)) return null;
  const parts = latexToPlain(latex).split("=").map((x) => x.trim());
  if (parts.length < 2) return null;
  let last: { v: number; unit: string; text: string } | null = null;
  let checked = false;
  for (const text of parts) {
    if (!/\d/.test(text)) continue;
    let q: Quantity;
    try {
      q = evaluateQuantity(text.replace(/(\d)\s*%/g, "$1/100").replace(/\)\s*\(/g, ")*("));
    } catch {
      last = null;
      continue;
    }
    if (last) {
      // Rounded results are fine, to the digits that are shown.
      const shown = /\.(\d+)/.exec(text)?.[1].length ?? 0;
      const slack = 0.51 * 10 ** -shown;
      const sameUnit = last.unit === q.unit;
      // Units often appear only at the end of a line; compare the size then.
      if (sameUnit && Math.abs(last.v - q.value) > Math.max(slack, 0.02 * Math.abs(last.v)) && !(q.unit && closeEnough(last.v, q.value))) return { ok: false, reason: `${last.text} is ${Number(last.v.toPrecision(5))}, not ${text}` };
      if (sameUnit) checked = true;
    }
    last = { v: q.value, unit: q.unit, text };
  }
  return checked ? { ok: true } : null;
}

/**
 * Read a value from text that may be a sentence ("The time constant is
 * 1 second.", "I_3 = 1 A", "about 2 mA"). Tries the whole text first, then
 * each "number unit" phrase from the end (answers usually end with the value).
 */
export function readQuantity(text: string): Quantity {
  try {
    return evaluateQuantity(text);
  } catch {
    /* fall through to phrases */
  }
  const plain = latexToPlain(text);
  try {
    return evaluateQuantity(plain.replace(/^[^=]*=\s*/, ""));
  } catch {
    /* not a single value */
  }
  // "w*L^2/8" is a formula, not the number 8: that is for SymPy.
  if (isFormula(plain)) throw new Error(`"${text}" is a formula`);
  const cleaned = normalizeExpr(text).replace(/\$|\\[a-z]+|[{}]|\*\*/g, " ");
  const phrase = /[-+]?\d+(?:\.\d+)?(?:e[-+]?\d+)?(?:\s*[*/]?\s*[A-Za-z][A-Za-z0-9^]*(?:\s*\/\s*[A-Za-z][A-Za-z0-9^]*)?)?/g;
  const candidates = [...cleaned.matchAll(phrase)].map((m) => m[0].trim()).reverse();
  for (const c of candidates) {
    for (const attempt of [c, c.replace(/\s+[A-Za-z][A-Za-z0-9^]*$/, "")]) {
      try {
        return evaluateQuantity(attempt);
      } catch {
        /* next */
      }
    }
  }
  throw new Error(`No value found in "${text}"`);
}

export interface CheckResult {
  ok: boolean;
  computed?: Quantity;
  claimed?: Quantity;
  reason?: string;
}

export function closeEnough(a: number, b: number, relTol = 0.02): boolean {
  if (a === b) return true;
  const scale = Math.max(Math.abs(a), Math.abs(b), 1e-12);
  return Math.abs(a - b) / scale <= relTol;
}

/**
 * Check a claimed result against a computation, e.g.
 * checkStep("12 V / (4 kohm)", "3 mA") → ok.
 */
export function checkStep(compute: string, claimed: string, relTol = 0.02): CheckResult {
  let computed: Quantity;
  let claimedQ: Quantity;
  try {
    computed = evaluateQuantity(compute);
  } catch (e) {
    return { ok: false, reason: `Could not evaluate "${compute}": ${(e as Error).message}` };
  }
  try {
    claimedQ = readQuantity(claimed);
  } catch (e) {
    return { ok: false, computed, reason: `Could not read the claimed value "${claimed}": ${(e as Error).message}` };
  }
  if (computed.unit !== claimedQ.unit) {
    return {
      ok: false,
      computed,
      claimed: claimedQ,
      reason: `Unit mismatch: the computation gives ${computed.unit || "no unit"} but the answer is in ${claimedQ.unit || "no unit"}.`,
    };
  }
  if (!closeEnough(computed.value, claimedQ.value, relTol)) {
    return {
      ok: false,
      computed,
      claimed: claimedQ,
      reason: `The computation gives ${formatQuantity(computed)}, not ${formatQuantity(claimedQ)}.`,
    };
  }
  return { ok: true, computed, claimed: claimedQ };
}

/** Compare a student's final answer with the verified one (units converted). */
export function checkAnswer(expected: string, given: string, relTol = 0.02): CheckResult {
  let q: Quantity;
  try {
    q = readQuantity(expected);
  } catch (e) {
    return { ok: false, reason: `Could not evaluate the expected answer: ${(e as Error).message}` };
  }
  return checkAgainst(q, given, relTol);
}

/** Compare a given answer with a known quantity, converting units. */
export function checkAgainst(expected: Quantity, given: string, relTol = 0.02): CheckResult {
  let g: Quantity;
  try {
    g = readQuantity(given);
  } catch (e) {
    return { ok: false, computed: expected, reason: `Could not read the claimed value "${given}": ${(e as Error).message}` };
  }
  if (expected.unit !== g.unit) {
    return { ok: false, computed: expected, claimed: g, reason: `Unit mismatch: expected ${expected.unit || "no unit"} but the answer is in ${g.unit || "no unit"}.` };
  }
  if (!closeEnough(expected.value, g.value, relTol)) {
    return { ok: false, computed: expected, claimed: g, reason: `The computation gives ${formatQuantity(expected)}, not ${formatQuantity(g)}.` };
  }
  return { ok: true, computed: expected, claimed: g };
}

export function formatQuantity(q: Quantity): string {
  const v = Math.abs(q.value) >= 1e5 || (Math.abs(q.value) < 1e-3 && q.value !== 0) ? q.value.toExponential(3) : Number(q.value.toPrecision(4)).toString();
  return q.unit ? `${v} ${q.unit}` : v;
}

/** Compile y = f(x). The variable may have any one-letter name (w, z, t...). */
function curveOf(fn: string): (x: number) => number | null {
  const expr = normalizeExpr(fn).replace(/^[A-Za-z]\w*\s*(?:\(\s*\w+\s*\))?\s*=\s*/, "").replace(/\bln\b/g, "log");
  const code = parseScalar(expr).compile();
  const others = Object.fromEntries("wztuvrsnkpqyahmbcdg".split("").map((c) => [c, 0]));
  return (x) => {
    try {
      for (const k of Object.keys(others)) others[k] = x;
      const v = code.evaluate({ ...others, x, theta: x, pi: Math.PI, e: Math.E });
      return typeof v === "number" && Number.isFinite(v) ? v : null;
    } catch {
      return null;
    }
  };
}

/**
 * A unit calculator that remembers names: "I = 12 V / (6 kohm)", then
 * "I^2 * 4 kohm". Lines it cannot run give null.
 */
export class UnitCalculator {
  private scope: Record<string, unknown> = {};

  run(line: string, unit?: string): { quantity: Quantity; text: string } | null {
    const [, name, expr] = /^\s*(?:([A-Za-z]\w*)\s*=(?!=))?\s*([\s\S]+)$/.exec(line) ?? [];
    if (!expr || expr.length > 400) return null;
    try {
      const v: unknown = parseScalar(expr).compile().evaluate({ ...this.scope });
      if (name) this.scope[name] = v;
      const quantity = toQuantity(v);
      if (!Number.isFinite(quantity.value)) return null;
      return { quantity, text: showIn(v, unit) ?? formatQuantity(quantity) };
    } catch {
      return null;
    }
  }
}

/** 0.003 A reads better as 3 mA: use the unit asked for when it fits. */
function showIn(v: unknown, unit?: string): string | null {
  const u = unit?.trim();
  if (!u || typeof v === "number") return null;
  try {
    const n = (v as { toNumber: (u: string) => number }).toNumber(normalizeExpr(u));
    return Number.isFinite(n) ? `${Number(n.toPrecision(5))} ${u.replace(/k?ohm/, (x) => (x === "kohm" ? "kΩ" : "Ω"))}` : null;
  } catch {
    return null;
  }
}

export const valueAt = (fn: string, x: number): number | null => curveOf(fn)(x);

/** Sample a function of x for plotting. Returns null where undefined. */
export function sampleFunction(fn: string, domain: [number, number], n = 120): { x: number; y: number | null }[] {
  const f = curveOf(fn);
  const [a, b] = domain;
  return Array.from({ length: n + 1 }, (_, i) => {
    const x = a + ((b - a) * i) / n;
    return { x, y: f(x) };
  });
}
