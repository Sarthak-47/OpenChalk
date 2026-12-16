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
const safeEvaluate = math.evaluate.bind(math);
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

export function evaluateQuantity(expr: string): Quantity {
  const result = safeEvaluate(normalizeExpr(expr));
  if (typeof result === "number") return { value: result, unit: "" };
  if (result && typeof result === "object" && "toSI" in result) {
    const si = (result as Unit).toSI();
    const value = si.toNumber();
    const unit = si.formatUnits();
    return { value, unit };
  }
  throw new Error(`Not a number: ${expr}`);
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

/** Sample a function of x for plotting. Returns null where undefined. */
export function sampleFunction(fn: string, domain: [number, number], n = 120): { x: number; y: number | null }[] {
  const expr = normalizeExpr(fn).replace(/^y\s*=\s*/, "");
  const node = safeParse(expr);
  const code = node.compile();
  const [a, b] = domain;
  const out: { x: number; y: number | null }[] = [];
  for (let i = 0; i <= n; i++) {
    const x = a + ((b - a) * i) / n;
    let y: number | null = null;
    try {
      const v = code.evaluate({ x, pi: Math.PI, e: Math.E });
      y = typeof v === "number" && Number.isFinite(v) ? v : null;
    } catch {
      y = null;
    }
    out.push({ x, y });
  }
  return out;
}
