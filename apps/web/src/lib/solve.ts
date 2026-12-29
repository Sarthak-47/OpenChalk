import { algorithmFor, inventedNumbers } from "./math/algorithms";
import { asksGrowth, isTrace, masterTheorem } from "./math/growth";
import { z } from "zod";
import { chatJson, CUT_OFF, type ChatMessage, type ProviderConfig } from "./llm/providers";
import { compute, symbolicEqual } from "./math/engine";
import { dialect, Program, type Value } from "./math/program";
import { normalizeExpr, oddUnit, parseUnit, plainNumber, readUnits, unitList } from "./math/units";
import { checkAgainst, checkAnswer, checkEquation, closeEnough, latexToPlain, numbersIn, type CheckResult } from "./math/verify";

/**
 * Solve: step-by-step working, engineering style (givens, formula,
 * substitution, answer). The model decides the method and writes the
 * calculator input; it never writes a result. Every number comes from the
 * calculator (SymPy for matrices, calculus and statistics), because small
 * models pick the right method far more often than they get the sums right.
 */

const SolveOut = z.object({
  kind: z.enum(["calculation", "reasoning"]).default("calculation").describe("calculation: the answer is a number, a formula or a matrix. reasoning: a trace of an algorithm, code, SQL, a schedule, a proof, a design or an explanation"),
  problem: z.string().describe("The problem restated clearly"),
  givens: z.array(z.object({ symbol: z.string(), value: z.string().describe("Value with unit, e.g. 12 V"), meaning: z.string() })),
  find: z.string().describe("What to find"),
  concept: z.string().describe("The key idea or law to use, in one sentence (this is the first hint)"),
  steps: z
    .array(
      z.object({
        title: z.string().describe("Short name of the step, e.g. 'Apply KVL'"),
        explain: z.string().describe("Markdown + LaTeX: why this step, the formula, and the numbers put into it. Not the number it comes to"),
        compute: z.string().optional().describe("Calculator input for this step, naming its result, e.g. 'I = 12 V / (4 kohm)'"),
        unit: z.string().optional().describe("Unit to show the result in, e.g. mA. Leave out when there is none"),
      }),
    )
    .min(1),
  final: z.object({
    names: z.array(z.string()).describe("LaTeX name of each value in the final answer, e.g. ['b_0', 'b_1']"),
    compute: z.string().optional().describe("The final answer from names defined in the steps, e.g. 'I' or '[b0, b1]'"),
    unit: z.string().optional().describe("Unit of the answer, e.g. kW. One for each value when there are several: 'A, W'"),
    check: z.string().optional().describe("The same answer again in ONE line by a different or more direct route, using only numbers from the problem, e.g. 'inv([[2,1],[1,3]])' or '12 V / (6 kohm)'"),
    words: z.string().optional().describe("Only when the answer is not a value or formula: the answer in one sentence"),
  }),
});
type Raw = Omit<z.infer<typeof SolveOut>, "kind"> & { kind?: "calculation" | "reasoning" };

/** Only what has to change. Writing the whole solution again takes a model on the student's computer 10 to 20 seconds. */
const Patch = z.object({
  steps: z.array(
    z.object({
      step: z.number().describe("Number of the step to correct. One more than the last step adds a step"),
      title: z.string().optional().describe("Only for an added step"),
      compute: z.string().describe("The corrected calculator input of this step, complete"),
      explain: z.string().optional().describe("Only when the explanation has to change too"),
    }),
  ),
  // Without the names: a small model given that list here did not stop writing for eight minutes.
  final: SolveOut.shape.final.omit({ words: true, names: true }).partial().optional().describe("Only the parts of the final answer that change"),
});

/** Room for a correction or a one-line calculation, ten times over. */
const SHORT = 1200;
/** Steps never need more. A small model that starts repeating itself would go on for minutes. */
const STEPS = 4000;

/** The solution with the corrected lines in it, or null when they do not fit. */
export function patched(raw: Raw, patch: z.infer<typeof Patch>): Raw | null {
  const steps = [...raw.steps];
  for (const p of [...patch.steps].sort((a, b) => a.step - b.step)) {
    const i = p.step - 1;
    if (!Number.isInteger(i) || i < 0 || i > steps.length) return null;
    const old = steps[i];
    steps[i] = old ? { ...old, compute: p.compute, explain: p.explain || old.explain } : { title: p.title || "One more step", explain: p.explain ?? "", compute: p.compute };
  }
  const final = Object.fromEntries(Object.entries(patch.final ?? {}).filter(([, v]) => v !== undefined && v !== ""));
  return { ...raw, steps, final: { ...raw.final, ...final } };
}

export interface SolveStep {
  title: string;
  explain: string;
  compute?: string;
  result?: string;
  check: CheckResult | null;
}

export interface Solution {
  problem: string;
  givens: { symbol: string; value: string; meaning: string }[];
  find: string;
  concept: string;
  steps: SolveStep[];
  answer: string;
  answerCheck: CheckResult | null;
  /** The answer's values, when there are several (a matrix, two roots). */
  answerValues?: number[];
  /** The same values in the units the student sees. */
  answerShown?: number[];
  /** Several answers, measured in units. */
  answerUnits?: boolean;
  /** The unit a single answer is shown in. */
  answerUnit?: string;
  /** A formula answer as plain text, for comparing with SymPy. */
  answerExpr?: string;
  /** True when the answer and every computed step came from the calculator. */
  verified: boolean;
  /** What the problem would have to say for a number to come out. */
  missing?: string[];
  /** Values the working uses although the problem does not give them: "f = 50 Hz". */
  assumed?: string[];
  /** Worked out in words: there was nothing for the calculator to do. */
  reasoned?: boolean;
  /** Why not, in the calculator's words. For finding out what went wrong. */
  issues?: string[];
}

const LANGUAGE_AT = '"compute" is one of two kinds.';
const SYSTEM = `You solve engineering, maths, statistics and machine learning problems step by step like a good textbook: list the givens, name the governing idea, then the steps. Use LaTeX between $ signs for all maths in explanations.

You do NOT do arithmetic. A calculator runs your "compute" and shows the result to the student, so never write a computed number yourself: write the formula and what goes into it, and stop before the equals sign of the result.

"compute" is one of two kinds. Name each result, and use the names in later steps:
1. With units: "I = 12 V / (2 kohm + 4 kohm)", then "P = I^2 * 4 kohm" (V, A, ohm, kohm, N, kN, m, mm, s, kg, Pa, MPa, J, W, deg, degC). Units inside every number, compound ones in brackets: "4186 J/(kg K)". Never convert units yourself: write "50 mm", not "50/1000". Take every value from the problem with its unit, and define constants you need: "g = 9.81 m/s^2". Several answers go in one list, "[I, P]", with "unit": "A, W".
2. Without units, the maths language. Several lines are separated by ";", e.g. "A = [[4,1],[2,3]]; lam = eigenvals(A)".
   + - * / ^ and @ for matrix product, exp log (natural) log2 sqrt sin cos tan tanh sigmoid relu softmax abs sum prod mean median var std (divide by n: whole population, MLE) svar sstd (divide by n-1: estimates from a sample, t tests) tstat(data, mu) cov corr max min argmax; x[0] is the first item of a list
   matrices: det inv transpose trace rank nullspace(A) rref eigenvals eigenvecs singvals solve_linear(A,b) lstsq(X,y) design(x) (adds the column of ones) dot norm cross outer hadamard conv(X,K) stationary(P) (Markov chain, rows are the current state)
   calculus: diff(f,x) diff(f,x,2) grad(f,[x,y]) hessian(f,[x,y]) jacobian subs(f,x,1,y,2) integrate(f,x) integrate(f,x,a,b) limit(f,x,a) solve(eq,x) (means eq = 0), several equations at once as "x, y = solve([x + y - 3, x - y - 1], [x, y])", taylor(f,x,0,2) (up to x^2) series_sum(f,k,1,n); oo is infinity
   differential equations: dsolve(diff(y,x) + 2*y - exp(-x), y, x, [3]) (equation = 0, then y, x and the values y(0), y'(0), ...), laplace(f,t,s) inv_laplace(F,s,t)
   statistics: normal_pdf normal_cdf(x,mu,sd) normal_inv(p) binom_pmf(k,n,p) binom_cdf poisson_pmf(k,lam) factorial binomial entropy(p) (bits, takes counts too) kl(p,q) (nats) kl_normal(mu1,sd1,mu2,sd2) (between normals, takes standard deviations) cross_entropy(p,q)
A function may be defined and called: "f(x) = x^3 - 2; df = diff(f, x); x1 = x0 - f(x0)/df(x0)". Lists are indexed from 0 with range(n): "sum(a[i]*b[i] for i in range(4))". corr(x, y) is the correlation. A sum over data may be written sum((x - mu)^2 for x in data).
Nothing else exists: no other Python, no "from ... to", no words. Write integrals as integrate(f,x,a,b) and derivatives as diff(f,x). A name must be defined ("name = ...") before it is used, the values from the problem too. "final.compute" uses names from the steps, never a number you worked out. It holds everything the question asks for: two eigenvalues and a ratio are "[lam[0], lam[1], ratio]". "final.check" gets the same answer a second way, straight from the numbers in the problem, so that slips show up: use the built-in function when there is one.
Prefer built-in functions to working by hand: eigenvals(A) rather than expanding determinants, inv(A) rather than cofactors, unless the problem asks for that method.
Every step explains itself in 30 to 80 words: why this step comes now and why the law or method holds here, then the formula, then the same formula with this problem's numbers in it. Never leave an explanation empty. At most 7 steps.`;

/** Turn a program into single lines, so one bad line does not lose the rest. */
export function linesOf(code: string): string[] {
  const out: string[] = [];
  let open = "";
  // "a = 1, b = 2" is two lines; the comma of f(x, y) or "x, y = solve(...)" is not a break.
  let depth = 0;
  const text = [...code].map((ch, i) => {
    if ("[({".includes(ch)) depth++;
    else if ("])}".includes(ch)) depth--;
    return ch === "," && depth === 0 && code.slice(0, i).split(/;|\n/).at(-1)!.includes("=") && /^\s*[A-Za-z]\w*\s*=(?!=)/.test(code.slice(i + 1)) ? ";" : ch;
  }).join("");
  for (const part of text.split(/;|\n/)) {
    open += (open ? " " : "") + part.replace(/#.*/, "").replace(/\blambda\b/g, "lam").trim();
    // A matrix may be written over several lines.
    if ((open.match(/[[(]/g)?.length ?? 0) > (open.match(/[\])]/g)?.length ?? 0)) continue;
    if (open) out.push(open);
    open = "";
  }
  return open ? [...out, open] : out;
}

const near = (a: number, b: number) => Math.abs(a - b) <= Math.max(0.02 * Math.abs(b), 0.0051);
/** "[0, 0.8]" is a number the model made up, not something to calculate. */
export const isLiteral = (code: string) => /\d/.test(code) && /^(?:[A-Za-z]\w*\s*=(?!=))?[\s\d.,()[\]eE+-]*$/.test(code) && !/\d\s*[-+]\s*\d/.test(code);

/** Digits of constants that everybody looks up. The power of ten does not matter. */
const PHYSICS = [2.998, 3, 6.674, 6.67, 6.626, 1.602, 1.6, 9.109, 1.673, 8.854, 8.85, 8.99, 9, 1.381, 1.38, 5.67, 6.022, 9.6485, 1.257, 2.87, 1.005, 7.18, 4.186, 4.18, 4.19, 4.2, 1.013];
const TEXTBOOK = [0, 1, 9.8, 9.81, 3.14, 3.1416, 8.314, 1.96, 1.645, 2.576];

/**
 * "b = [16, 35]" when the problem has no 35: the model did that sum in its
 * head. Returns the numbers nothing accounts for. A whole number on its own
 * may be a count, so it passes.
 */
export function typedNumbers(line: string, source: string): number[] {
  if (!isLiteral(line)) return [];
  const read = (t: string) => (t.match(/(?<![\w.])\d*\.?\d+(?:e[-+]?\d+)?/gi) ?? []).map(Number);
  const mine = read(line.replace(/^\s*[A-Za-z]\w*\s*=/, ""));
  if (mine.length === 1 && Number.isInteger(mine[0])) return [];
  const known = [...TEXTBOOK, ...read(source).flatMap((n) => [n, n / 100, 1 - n / 100, 1 - n])];
  return [...new Set(mine)].filter((n) => !known.some((k) => Math.abs(k - n) < 1e-9));
}

const CONSTANTS = /^(?:pi|e|E|oo|inf|infinity|ans|alpha|beta|gamma|delta|epsilon|eta|theta|lam|lambda|mu|nu|rho|sigma|tau|phi|omega)$/;

/**
 * Names used before any step defined them. SymPy takes those for unknowns and
 * answers "lam" to "lam", so they go back to the model. A single letter may
 * really be an unknown (x in a derivative) unless the problem gives its value.
 */
export function undefinedNames(line: string, defined: Set<string>, given: Set<string>): string[] {
  line = line.replace(/\s(?:evaluated\s+)?at\s+[A-Za-z]\w*\s*=/g, " ");
  const used = line.replace(/^\s*[A-Za-z]\w*(?:\s*,\s*[A-Za-z]\w*)*\s*=(?!=)/, "").match(/(?<![\w.])[A-Za-z]\w*(?!\w|\s*\()/g) ?? [];
  // The x of "x^2 for x in data" belongs to the loop.
  const loop = new Set([...line.matchAll(/\bfor\s+([A-Za-z]\w*(?:\s*,\s*[A-Za-z]\w*)*)\s+in\b/g)].flatMap((m) => [...m[1].split(/\s*,\s*/), "for", "in", "if"]));
  return [...new Set(used)].filter((n) => !loop.has(n)).filter((n) => !defined.has(n) && (given.has(n) || (n.length > 1 && !CONSTANTS.test(n))));
}

const GREEK = "alpha|beta|gamma|delta|epsilon|zeta|eta|theta|kappa|lambda|mu|nu|xi|pi|rho|sigma|tau|phi|chi|psi|omega";
const isGreek = (word: string) => new RegExp(`^(?:${GREEK})$`).test(word[0].toLowerCase() + word.slice(1));

/** A calculator name as maths: lam1, x_bar, A_inv, grad_w1. LaTeX is left alone. */
export function nice(name: string): string {
  // The first item of a list is the first value to a reader.
  const item = /^([A-Za-z]\w*)\[(\d+)\]$/.exec(name);
  if (item) return nice(`${item[1].replace(/\d+$/, "")}${Number(item[2]) + 1}`);
  const m = /^([A-Za-z]+?)(?:_?(\d+)|_(\w+))?$/.exec(name);
  if (!m) return name;
  const [, word, digits, sub] = m;
  const greek = word === "lam" ? "lambda" : word;
  const base = isGreek(greek) ? `\\${greek}` : word.length > 1 ? `\\text{${word}}` : word;
  if (sub === "bar" || sub === "hat") return `\\${sub}{${base}}`;
  if (sub === "inv") return `${base}^{-1}`;
  if (sub === "sq") return `${base}^2`;
  const under = digits ?? sub?.replace(/_/g, " ");
  return under ? `${base}_{${under.length > 1 && !/\d/.test(under) ? `\\text{${under}}` : under.replace(/_/g, "")}}` : base;
}

/**
 * Names for the values of the final answer. The model's own list is used only
 * when it does not call one thing by another's name ("E" for "x_bar + E").
 */
export function answerNames(names: string[], code: string, defined: Set<string>): string[] {
  const parts = code.replace(/^\s*[A-Za-z]\w*\s*=(?!=)/, "").trim().replace(/^\[((?:[^[\]]|\w\[\d+\])*)\]$/, "$1").split(",").map((x) => x.trim());
  if (parts.length > 1 && parts.every((p) => /^[A-Za-z]\w*(?:\[\d+\])?$/.test(p))) return parts.map(nice);
  const bare = names.map((n) => n.replace(/^\$|\$$/g, "").trim()).filter(Boolean);
  const plain = (n: string) => n.replace(/[\\{}\s]/g, "");
  if (bare.some((n, k) => defined.has(plain(n)) && parts[k] !== plain(n))) return [];
  return bare.map(nice);
}

/** "Find b0 and b1": beta[0], beta[1] are shown under the names the question uses. */
export function askedNames(problem: string, names: string[]): string[] {
  const ask = /\b(?:find|give|compute|determine|calculate|estimate)\s+\$?([A-Za-z]\w{0,3}(?:(?:\s*,\s*(?:and\s+)?|\s+and\s+)[A-Za-z]\w{0,3})+)\$?\s*[.?]?\s*$/i.exec(problem)?.[1];
  const wanted = ask?.split(/\s*,\s*(?:and\s+)?|\s+and\s+/) ?? [];
  const oneList = names.length > 1 && names.every((n, i) => n === names[0].replace("_{1}", `_{${i + 1}}`));
  return oneList && wanted.length === names.length && !wanted.some((n) => /^(?:the|its|all|any)$/i.test(n)) ? wanted.map(nice) : names;
}

/** Room between the rows of a matrix with fractions. */
const airy = (latex: string) => (latex.includes("\\frac") ? latex.replaceAll(" \\\\ ", " \\\\[6pt] ") : latex);
/** "X^T X" and "pi_0" in a sentence, as maths. */
export function typeset(text: string): string {
  if (/[$`]/.test(text)) return text;
  return text
    .replace(/(?<![\w^])([A-Za-z])\^(T|-1|\d)(?!\w)/g, (_, base, power) => `$${base}^{${power}}$`)
    .replace(/(?<![\w^$])([A-Za-z]+)_(\d{1,2}|[a-z])(?![\w^])/g, (all, word) => (word.length === 1 || isGreek(word) ? `$${nice(all)}$` : all));
}

/** The same numbers, in any order for a few roots, in order for a matrix. */
function sameValue(a: Value, b: Value): boolean | null {
  if (a.numbers.length === 0 || b.numbers.length === 0) return null;
  if (a.quantity && b.quantity && a.quantity.unit !== b.quantity.unit) return a.quantity.unit && b.quantity.unit ? false : null;
  if (a.numbers.length !== b.numbers.length) return b.numbers.length === 1 || a.numbers.length === 1 ? null : false;
  const close = (x: number, y: number) => Math.abs(x - y) <= Math.max(0.01 * Math.abs(y), 1e-9);
  return a.numbers.every((x, i) => close(x, b.numbers[i])) || (a.numbers.length <= 4 && a.numbers.every((x) => b.numbers.some((y) => close(x, y))));
}

/** "w_0", "0" as "w_0 = 0": values of the problem, for steps that forget to name them. */
export function givenLine(symbol: string, value: string): string | null {
  const name = symbol.replace(/[$\\{}\s]/g, "").replace(/^lambda/, "lam");
  const v = normalizeExpr(value.replace(/\$/g, "").replace(/\\(?:,|;|text|mathrm)/g, " ").replace(/\\(?:times|cdot)/g, "*").replace(/\\Omega/g, "ohm").replace(/\^?\s*\{?\\circ\}?/g, " deg").replace(/\bdeg\s*C\b/g, "degC").replace(/[{}]/g, "")).replace(/(\d),(?=\d{3}\b)/g, "$1").replace(/\s+/g, " ").trim();
  // f(x) = ln(1+x), in the calculator's own notation.
  if (/^[A-Za-z]\w*\([A-Za-z]\w*(?:,[A-Za-z]\w*)*\)$/.test(name)) return /^[\w\s+*/^().-]+$/.test(v) && !/[A-Za-z]{2,} [A-Za-z]/.test(v) ? `${name} = ${v}` : null;
  if (!/^[A-Za-z]\w*$/.test(name)) return null;
  // The vector (1, 2, 3).
  if (/^\(\s*-?[\d.]+(?:\s*,\s*-?[\d.]+)+\s*\)$/.test(v)) return `${name} = [${v.slice(1, -1).trim()}]`;
  const plain = /^[-+]?\d+(?:\.\d+)?(?:e-?\d+)?(?:\s*\/\s*\d+(?:\.\d+)?)?(?:\s*[A-Za-zµ]+(?:\^?\d)?(?:\/[A-Za-z]+(?:\^?\d)?)?)?$/.test(v);
  // "4186 J/kg K", "0.001 Pa s", "25 degC".
  const measured = /^([-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?)\s*([A-Za-z%/].*)$/.exec(v);
  return plain || (measured && parseUnit(measured[2])) || (/^\[[\s\d.,[\]eE+-]*\]$/.test(v) && v.length > 2) ? `${name} = ${v}` : null;
}

/** Letters in a result that the problem never mentions: "f + x" for an f that nothing defines. */
export function strayNames(text: string, problem: string): string[] {
  // A single letter counts as written: "A" is not the word "a", and not the A of "40 A" either.
  const flat = (s: string) => s.replace(/_/g, "").replace(/lambda/g, "lam").replace(/[A-Za-z]\w+/g, (w) => w.toLowerCase());
  const bare = problem.replace(/(\d\s*)(?:[kMGmµun]?(?:[VAWNJFHTC]|Hz|Pa)|[kKgmsL]|[kcm]m|kg)(?![\w(^])(?!\s*[-+*=])/g, "$1 ").replace(/(^|[.?!:]\s+)A(?=\s+[a-z])/g, "$1");
  const known = new Set(flat(bare).match(/[A-Za-z]\w*/g) ?? []);
  const used = text.match(/(?<![\w.])[A-Za-z]\w*(?!\w|\s*\()/g) ?? [];
  return [...new Set(used)].filter((n) => !/^(?:e|E|I|C|pi|oo|exp|True|False|Matrix)$/.test(n) && !known.has(flat(n)));
}

const QUANTITIES: [RegExp, string, string[]][] = [
  [/\b(?:power|heat (?:flow|transfer|loss) rate)\b(?!\s*(?:factor|series|law|gain|of (?:a|the) test))/i, "power", ["W"]],
  [/\b(?:stress|pressure)\b(?!\s*(?:head|ratio|intensity|concentration))/i, "pressure or stress", ["Pa"]],
  [/\bcurrent\b(?!\s*(?:ratio|gain|density))/i, "current", ["A"]],
  [/\b(?:voltage|e\.?m\.?f\.?|potential difference)\b(?!\s*(?:ratio|gain))/i, "voltage", ["V"]],
  [/(?<!electromotive |magnetomotive )\bforce\b/i, "force", ["N"]],
  [/\b(?:speed|velocity)\b(?!\s*ratio)/i, "speed", ["m/s", "1/s"]],
  [/\b(?:acceleration|retardation|deceleration)\b/i, "acceleration", ["m/s^2", "1/s^2"]],
  [/\b(?:deflection|elongation|diameter|thickness)\b(?!\s*ratio)/i, "length", ["m"]],
];

/** "Find the power" and nothing in the answer is measured in watts: 150 W m is no heat flow. */
export function wrongKind(problem: string, units: string[] | undefined): string | null {
  // "How many packets" is a plain number: 2.5 kb is bits divided by a number that lost its unit.
  if (/\bhow many (?!(?:more |total )?(?:k|m|g|t|kilo|mega|giga|tera)?(?:bits?|bytes?|b)\b)[a-z]|\bnumber of (?!(?:k|m|g)?(?:bits?|bytes?)\b)[a-z]|\bin (?:packets|segments|frames)\b/i.test(problem) && units?.length === 1 && parseUnit(units[0])?.unit === "bits") return "the question asks for a number of things, but this comes out in bits. Write every size with its unit, e.g. \"1500 * 8 b\", so that the bits cancel";
  const asks = [...problem.matchAll(/\b(?:find|give|compute|determine|calculate|estimate|what (?:is|are))\b((?:[^.?]|\.(?=\d))*)/gi)].map((m) => m[1]).join(" ; ");
  if (!units?.length || !asks || /\bper\b|\bdB|ratio|percent|efficien|factor|in terms of|coefficient|flux|normali[sz]ed|dimensionless/i.test(asks)) return null;
  // In "the frequency of the generated voltage" only the frequency is asked for.
  const heads = asks.replace(/\brate of heat\b/gi, "power").split(/\band\b|[,;]/i).map((a) => a.replace(/\b(?:of|for|in|at|from|by|through|across|on|under|when|if|to|due|that|which)\b.*$/i, "")).join(" ; ");
  const [, what, right] = QUANTITIES.find(([asked, , fine]) => asked.test(heads) && !fine.some((u) => units.includes(parseUnit(u)!.unit))) ?? [];
  return what ? `the question asks for a ${what}, but nothing here is measured in ${right![0]}` : null;
}

/** What an answer still contains although nothing gives it a value. */
function openLetters(formula: string, asked: string): string[] {
  // y(t), F(s): the answer to a differential equation is a function, of a letter the problem may not name.
  const ofFunction = /differential|laplace|transform|\bdy\b|y''?|[a-z]\([a-z]\)/i.test(asked);
  return formula && /\d/.test(asked) ? strayNames(formula, asked).filter((n) => !(ofFunction && /^[txs]$/.test(n))) : [];
}

/** The pump head in "9810 H Q": a letter that no line sets and that no given value could stand for. */
export function neverGiven(s: Pick<Solution, "givens" | "steps" | "answerExpr">, problem: string): string[] {
  if (!hasUnits(problem)) return [];
  const base = (n: string) => n.replace(/[$\\{}\s]/g, "").replace(/_.*/, "");
  const taken = new Set([...s.givens.map((g) => base(g.symbol)), ...s.steps.flatMap((x) => linesOf(x.compute ?? "").flatMap((l) => /^\s*([A-Za-z]\w*)\s*=(?!=)\s*[^\s?]/.exec(l)?.[1] ?? [])).map(base)]);
  return openLetters(s.answerExpr ?? "", problem).filter((n) => (/^[A-Za-z](?:_\w+)?$/.test(n) || isGreek(base(n))) && !taken.has(base(n)));
}

const hasUnits = (text: string) => {
  try {
    return readUnits(text).hasUnits;
  } catch {
    return false;
  }
};

/** Letters the question fixes: x and y of "at (x, y) = (1, 2)", w and b of "at w = 0, b = 0". */
export function fixedNames(problem: string): string[] {
  const out: string[] = [];
  const t = problem.replace(/[$\\]/g, "");
  for (const m of t.matchAll(/\bat\s+(?:the\s+point\s+)?\(([A-Za-z]\w*(?:\s*,\s*[A-Za-z]\w*)*)\)\s*=\s*\(/g)) out.push(...m[1].split(/\s*,\s*/));
  for (const m of t.matchAll(/\bat\s+((?:[A-Za-z]\w*\s*=\s*-?[\d.]+(?:\s*(?:,|and)\s*)*)+)/g)) out.push(...[...m[1].matchAll(/([A-Za-z]\w*)\s*=/g)].map((x) => x[1]));
  return [...new Set(out)];
}

/** "Find the minimising w and the minimum value" wants two values. */
export function wantsSeveral(problem: string): boolean {
  const ask = [...problem.matchAll(/\b(?:find|give|compute|determine|calculate|evaluate|state)\b([^.?]*)/gi)].at(-1)?.[1] ?? "";
  // "Give b0 and b1" too.
  const list = ask.split(/\b(?:given|if|when|where|assuming|using|with|for|from|at)\b/i)[0];
  return !/\bbetween\b/i.test(ask) && (/^[^,\d]{3,},[^\d]*?,?\s+and\s+[a-z]{3}/i.test(list) || /\b(?:and|as well as)\s+(?:the|its|their|also)\b/i.test(ask) || /^\s*\$?[A-Za-z](?:_?\d)?\$?(?:\s*,\s*\$?[A-Za-z](?:_?\d)?\$?)*,?\s+and\s+\$?[A-Za-z](?:_?\d)?\$?(?!\w)/.test(ask));
}

/**
 * "eta = P_out / P_in * 100" with the unit % would be shown as 9708 %: the
 * unit already stands for the hundred. Not when 100 is a value of the problem.
 */
export function oncePercent(parts: { lines: string[]; unit?: string }[], asked: string): void {
  if (/(?<![\d.])100(?![\d.])/.test(asked.replace(/100\s*(?:%|(?:[kMmµu]?(?:VA|Hz|Pa|[VAWNJ])|rpm|ohms?|Ω)(?![A-Za-z]))/g, ""))) return;
  const wanted = new Set<string>();
  for (const p of parts) {
    const last = p.lines.at(-1);
    if (!last || !p.unit?.includes("%")) continue;
    const name = /^\s*([A-Za-z]\w*)\s*=(?!=)/.exec(last)?.[1];
    const items = last.replace(/^\s*[A-Za-z]\w*\s*=(?!=)/, "").trim().replace(/^\[(.*)\]$/, "$1").split(",").map((x) => x.trim());
    const units = unitList(p.unit, items.length);
    if (name && items.length === 1) wanted.add(name);
    items.forEach((x, i) => units[i]?.trim() === "%" && /^[A-Za-z]\w*$/.test(x) && wanted.add(x));
  }
  const all = parts.flatMap((p) => p.lines);
  for (const p of parts)
    p.lines = p.lines.map((line, i) => {
      const [, name, value] = /^\s*([A-Za-z]\w*)\s*=(?!=)\s*(.*)$/.exec(line) ?? [null, "", line];
      const mine = name ? wanted.has(name) : p.unit === "%" && i === p.lines.length - 1;
      let flat = value;
      for (let k = 0; k < 6; k++) flat = flat.replace(/\([^()]*\)/g, "_");
      if (!mine || !/^100\s*\*(?!\*)|(?<!\*)\*\s*100$/.test(flat.trim()) || /[+-]/.test(flat)) return line;
      // Used again further on, it may be the hundredfold that is meant.
      if (name && all.some((l) => l !== line && new RegExp(`(?<!\\w)${name}(?!\\w)`).test(l) && /[*/+^-]/.test(l))) return line;
      return `${name ? `${name} = ` : ""}(${value}) / 100`;
    });
}

const ROUTES = "The two routes disagree:";
/** "final_val = 2" says nothing to a student. */
const WORKING_NAME = /^(?:\\text\{)?(?:final|result|ans(?:wer)?|output|res|val(?:ue)?)\b/i;

interface Verified {
  solution: Solution;
  problems: string[];
}

/**
 * Letters that stand for something the problem gives no value for: listed by the model as unknown,
 * or an area, voltage, length or time that "F / A" and "20 kN / A" divide by.
 */
export function notGiven(givens: { symbol: string; value: string }[], lines: string[], problem: string): string[] {
  const set = new Set(lines.flatMap((l) => /^\s*([A-Za-z]\w*)\s*=(?!=)/.exec(l)?.[1] ?? []));
  const divided = lines
    .filter((l) => !/^\s*(?:mu|eps|k_?B|k_?e)\w*\s*=/i.test(l))
    .flatMap((l) => [...l.matchAll(/(?:[\w)]\s+\/\s+|[A-Za-z)]\s*\/\s*\(?)([AVLT])(?![\w^(])(?!\s*\^)/g)].filter((m) => !/\d\s*[A-Za-z]+\/$/.test(l.slice(0, m.index + m[0].length - 1))).map((m) => m[1]))
    // "12 V" in the problem: there V is the unit.
    .filter((n) => !new RegExp(`(?:\\d|\\d\\s*[kmMµun])\\s*${n}(?!\\w)|/\\s*${n}(?!\\w)`).test(problem));
  const listed = givens.filter((g) => /^\W*(?:unknown|not given|not specified|unspecified|missing|n\/?a|none|\?)?\W*$/i.test(g.value)).map((g) => g.symbol.replace(/[$\\{}\s]/g, ""));
  const known = new Set(givens.filter((g) => /\d/.test(g.value)).map((g) => g.symbol.replace(/[$\\{}\s]/g, "")));
  return [...new Set([...listed, ...divided.filter((n) => !known.has(n))])].filter((n) => /^[A-Za-z]\w*$/.test(n) && !set.has(n));
}

/** "f = 50 Hz" on a line of its own, or "2 * pi * 50 Hz": a value the model put in, not one it worked out. */
export function valueLines(lines: string[]): { symbol: string; value: string; meaning: string }[] {
  return lines.flatMap((l) => {
    const m = /^\s*([A-Za-z]\w*)\s*=\s*(\d+(?:\.\d+)?\s*[A-Za-z][A-Za-z\s/^()\d*-]*)$/.exec(l);
    if (m && parseUnit(m[2].replace(/^[\d.]+\s*/, ""))) return [{ symbol: m[1], value: m[2].trim(), meaning: "" }];
    // The mains frequency is what gets filled in without a word.
    return [...l.matchAll(/(?<![\w.])\d+(?:\.\d+)?\s*k?Hz\b/g)].map((f) => ({ symbol: "f", value: f[0], meaning: "" }));
  });
}

/** "f = 50 Hz" where the problem says nothing of the kind. Only measured values: a count may be written as a word. */
export function assumedValues(givens: { symbol: string; value: string; meaning: string }[], problem: string): string[] {
  const read = (t: string) => (t.replace(/(\d),(?=\d{3}(?!\d))/g, "$1").replace(/(\d),(?=\d)/g, "$1.").match(/\d*\.?\d+(?:e[-+]?\d+)?/gi) ?? []).map(Number);
  const known = [...TEXTBOOK, ...PHYSICS, 9.80665, 273.15, ...read(problem).flatMap((n) => [n, n * 3.6, n / 3.6, n * 60, n / 60, n * 3600, n / 3600, ...(/°|\\circ|celsius|\bdeg/i.test(problem) ? [n + 273, n + 273.15] : [])])];
  const same = (a: number, b: number) => {
    const k = Math.round(Math.log10(a / b));
    return a > 0 && b > 0 && Math.abs(a / b / 10 ** k - 1) < 0.004;
  };
  return givens.flatMap((g) => {
    const value = g.value.replace(/\$|\\(?:text|mathrm|,)|[{}]/g, " ").trim();
    const m = /^(\d+(?:\.\d+)?)\s*[A-Za-zΩµ°/]/.exec(value);
    return !m || !Number(m[1]) || known.some((n) => same(Number(m[1]), n)) ? [] : [`${g.meaning ? `${g.meaning}: ` : ""}${g.symbol.replace(/[$\\{}]/g, "")} = ${value.replace(/\s+/g, " ")}`];
  });
}

/** The values of the problem as calculator lines, for the names that no line sets itself. */
function givenLines(raw: Raw, lines: string[], own: string[], say: (line: string) => string): string[] {
  const named = new Set(lines.flatMap((l) => /^\s*([A-Za-z]\w*)\s*=(?!=)/.exec(l)?.[1] ?? []));
  // Functions last: they may use the other values.
  const givens = [...raw.givens].sort((a, b) => Number(a.symbol.includes("(")) - Number(b.symbol.includes("(")));
  const out = givens.flatMap((g) => {
    const line = givenLine(g.symbol, say(g.value));
    const [left = "", val = ""] = line?.split(" = ") ?? [];
    const name = left.replace(/\(.*/, "");
    // Left alone when it is the unknown of a derivative there (a one-line check keeps its own unknowns).
    return line && !named.has(name) && !own.some((l) => new RegExp(`\\b(?:diff|grad|solve|integrate|hessian)\\(.*,\\s*\\[?${name}\\b`).test(l)) ? [say(line), ...(name.includes("_") ? [say(`${name.replace(/_/g, "")} = ${val}`)] : [])] : [];
  });
  // Everybody uses g without saying what it is.
  if (/(?<![\w.])g(?![\w(])/.test(lines.join(";").replace(/\d\s*g\b/g, "")) && ![...named].includes("g") && !out.some((l) => l.startsWith("g ="))) out.push("g = 9.81 m/s^2");
  return out;
}

async function work(raw: Raw, asked: string): Promise<Verified> {
  const problems: string[] = [];
  const say = dialect(asked);
  const parts = [...raw.steps.map((s) => ({ code: s.compute, unit: s.unit })), { code: raw.final.compute, unit: raw.final.unit }, { code: raw.final.check, unit: raw.final.unit }].map((p) => ({ lines: p.code ? linesOf(p.code).map(say) : [], unit: p.unit && say(`1 ${p.unit}`).slice(2) }));
  oncePercent(parts, asked);
  const extra = givenLines(raw, parts.flatMap((p) => p.lines), parts.slice(0, -1).flatMap((p) => p.lines), say);
  const all = [...extra, ...parts.flatMap((p) => p.lines)].slice(0, 40); // the engine takes no more: MAX_STEPS in compute.py
  const absent = notGiven(raw.givens, all, asked);
  const program = await Program.start(all, asked, parts.map((p) => p.unit), absent);
  // x in diff(f, x) or solve(eq, x) is an unknown on purpose.
  const defined = new Set(all.flatMap((l) => [...l.matchAll(/,\s*\[?\s*([A-Za-z]\w*(?:\s*,\s*[A-Za-z]\w*)*)\s*\]?\s*(?=[,)])/g)].filter(() => /\b(?:solve|dsolve|laplace|inv_laplace|diff|grad|hessian|jacobian|integrate|limit|subs|taylor|series_sum)\(/.test(l)).flatMap((m) => m[1].split(/\s*,\s*/))));
  absent.forEach((n) => defined.add(n));
  const given = new Set(raw.givens.filter((g) => /^[-+\d.[]/.test(g.value.trim())).map((g) => g.symbol.replace(/[$\\{}_]/g, "")));
  const run = (p: { lines: string[]; unit?: string }, where: string, quiet = false): Value | null => {
    const problem = (text: string) => !quiet && problems.push(text);
    let value: Value | null = null;
    p.lines.forEach((line, i) => {
      const typed = quiet ? [] : typedNumbers(line, asked);
      if (typed.length) problem(`${where}: "${line}" contains ${typed.slice(0, 4).join(", ")}, which the problem does not give. Do not work numbers out yourself: write the calculation, e.g. "b = transpose(X) @ y".`);
      const r = program.next(line, i === p.lines.length - 1 ? p.unit : undefined, (l) => undefinedNames(l, defined, given));
      value = r.value;
      if (r.missing.length) problem(`${where}: "${line}" uses ${r.missing.join(", ")}, which no earlier step defines. Write "${r.missing[0]} = ..." in the step that works it out or takes it from the problem.`);
      else if (r.problem) problem(`${where}: ${r.problem}.`);
      // A name whose line failed stays undefined, or it would pass for an unknown.
      if (value) for (const n of /^\s*([A-Za-z]\w*(?:\s*,\s*[A-Za-z]\w*)*)\s*=(?!=)/.exec(line)?.[1].split(",") ?? []) defined.add(n.trim());
    });
    return value;
  };

  run({ lines: extra }, "Given", true);
  const steps: SolveStep[] = raw.steps.map((s, i) => {
    const where = `Step ${i + 1} (${s.title})`;
    const before = problems.length;
    const v = run(parts[i], where);
    const mistake = problems.length > before ? problems.slice(before).find((p) => /comes out|mixes numbers/.test(p)) : undefined;
    let check: CheckResult | null = v ? (mistake ? { ok: false, reason: "The units of this step do not add up, so do not rely on its number." } : { ok: true, computed: v.quantity }) : null;
    // Any arithmetic the model wrote out anyway has to hold.
    for (const m of s.explain.matchAll(/\$\$?([^$]+)\$\$?/g)) {
      const eq = checkEquation(m[1]);
      if (eq && !eq.ok) {
        problems.push(`${where}: in the explanation, ${eq.reason}. Leave results out of explanations.`);
        check = { ok: false, reason: `${eq.reason}.` };
        break;
      }
    }
    return { title: s.title, explain: typeset(s.explain), compute: s.compute, result: v ? `$${airy(v.latex)}$` : undefined, check };
  });

  const code = raw.final.compute;
  const last = parts.at(-2)!;
  const ran = run(last, "Final answer");
  const circular = ran !== null && ran.formula !== undefined && ran.text === code?.trim();
  if (circular)
    problems.push(`Final answer: "${code}" is not defined in any step. Write "${code} = ..." in the step that works it out.`);
  const v = circular ? null : ran;
  const honest = v !== null && !(code && isLiteral(code));
  if (v && !honest) problems.push(`Final answer: "${code}" is a number you wrote yourself. Use the names defined in the steps.`);
  if (!code && (!raw.final.words || /\d/.test(raw.final.words))) problems.push('Final answer: "final.compute" is missing.');
  // The unknowns of solve() are what was asked for, so they cannot be part of the answer.
  const unknowns = new Set(all.flatMap((l) => [...l.matchAll(/\bsolve\(.*,\s*\[?\s*([A-Za-z]\w*(?:\s*,\s*[A-Za-z]\w*)*)\s*\]?\s*\)/g)].flatMap((m) => m[1].split(/\s*,\s*/))));
  const letters = v?.formula ?? "";
  const lacking = absent.filter((n) => new RegExp(`(?<!\\w)${n}(?!\\w)`).test(letters || (v ? "" : (code ?? ""))));
  if (lacking.length) problems.push(`Final answer: the problem gives no value for ${lacking.join(", ")}.`);
  if (v?.quantity && oddUnit(v.quantity) && !parts.at(-2)!.unit) problems.push(`Final answer: it comes out in "${v.quantity.unit}", which measures nothing. A letter without a value was probably read as a unit.`);
  const open = letters ? [...unknowns].filter((n) => new RegExp(`(?<!\\w)${n}(?!\\w)`).test(letters)) : [];
  if (open.length) problems.push(`Final answer: it still contains ${open.join(", ")} instead of a value. Keep what solve finds under those names: "${[...unknowns].join(", ")} = solve([...], [${[...unknowns].join(", ")}])".`);
  // "v" is still in the answer although the problem says v = 0.5.
  const left = v ? raw.givens.map((g) => givenLine(g.symbol, g.value)?.split(" = ") ?? []).filter(([n]) => n && new RegExp(`(?<!\\w)${n}(?!\\w)`).test(letters)) : [];
  if (left.length) problems.push(`Final answer: it still contains ${left.map(([n]) => n).join(", ")}. Put in the value from the problem, e.g. subs(${code}, ${left[0][0]}, ${left[0][1]}).`);
  const kind = v && program.unitful ? wrongKind(asked, v.units) : null;
  if (kind) problems.push(`Final answer: ${kind}. When the problem leaves out a value that is needed, name it with a letter and keep that letter in the answer.`);
  if (v?.unit === "%" && /efficien/i.test(asked) && v.numbers.length === 1 && Math.abs(v.numbers[0]) > 1) problems.push("Final answer: an efficiency cannot be more than 100 %. Leave out \"* 100\": the unit % already says it.");
  const stray = openLetters(letters, asked);
  if (stray.length) problems.push(`Final answer: it contains ${stray.join(", ")}, which neither the problem nor a step defines. Write "${stray[0]} = ..." first.`);
  const fixed = letters ? fixedNames(asked).filter((n) => new RegExp(`(?<!\\w)${n}(?!\\w)`).test(letters)) : [];
  if (fixed.length && !left.length) problems.push(`Final answer: it still contains ${fixed.join(", ")}, but the problem gives their values. Use subs(...) with those values.`);
  if (v && v.numbers.length === 1 && wantsSeveral(asked)) problems.push('Final answer: the question asks for more than one value. Put all of them in final.compute, e.g. "[w_opt, J_min]".');
  // The second route has to arrive at the same place.
  const again = v ? run(parts.at(-1)!, "final.check", true) : null;
  const agree = !v || !again ? null : sameValue(v, again);
  if (agree === false) problems.push(`${ROUTES} the steps give "${code}" = ${v!.text}, but final.check "${raw.final.check}" gives ${again!.text}. One of them is set up wrongly. Find out which and correct it.`);
  const listed = new Set(raw.givens.map((g) => g.symbol.replace(/[$\\{}\s]/g, "")));
  const assumed = [...new Set(assumedValues([...raw.givens, ...valueLines(parts.flatMap((p) => p.lines)).filter((g) => !listed.has(g.symbol))], asked))];
  const names = askedNames(asked, answerNames(raw.final.names, code ?? "", defined));
  // Without a value at the end, the last thing the calculator found is worth more than a sentence.
  const fallback = code || parts.some((p) => p.lines.length) ? steps.findLast((s) => s.result)?.result : undefined;
  let answer = fallback ?? raw.final.words ?? "";
  if (v) {
    answer =
      v.numbers.length > 1 && names.length === v.numbers.length
        ? `$${names.map((n, i) => `${n} = ${v.items?.[i] ?? (Math.abs(v.numbers[i]) < 1e6 ? Number(v.numbers[i].toPrecision(Number.isInteger(v.numbers[i]) ? 12 : 5)) : plainNumber(v.numbers[i]))}`).join(",\\; ")}$`
        : v.numbers.length > 1 && v.items?.length === v.numbers.length && v.units?.some(Boolean)
          ? `$${v.items.join(",\\; ")}$`
          : `$${names.length === 1 && !WORKING_NAME.test(names[0]) ? `${names[0]} = ` : ""}${airy(v.latex)}$`;
  }
  return {
    problems,
    solution: {
      problem: raw.problem,
      givens: raw.givens,
      find: raw.find,
      concept: typeset(raw.concept),
      steps,
      answer: answer.trim() || steps.at(-1)?.result || steps.at(-1)?.explain || "",
      answerCheck: honest ? { ok: true, computed: v.quantity } : null,
      answerValues: honest && v.numbers.length > 1 ? v.numbers : undefined,
      answerShown: honest && v.numbers.length > 1 ? v.shown : undefined,
      answerUnits: honest && v.items !== undefined ? true : undefined,
      answerUnit: honest ? v.unit : undefined,
      answerExpr: honest && v.formula ? v.formula : undefined,
      verified: honest && steps.every((s) => s.check === null || s.check.ok) && problems.length === 0,
      ...(problems.length > 0 && { issues: problems }),
      ...(assumed.length > 0 && { assumed }),
      ...(lacking.length > 0 && { missing: lacking.map((n) => `${raw.givens.find((g) => g.symbol.replace(/[$\\{}\s]/g, "") === n)?.meaning || "a value for"} ${n}`) }),
    },
  };
}

const Route = z.object({
  plan: z.string().describe("Before any calculation, in 2 to 5 short sentences: what is connected to what or what happens, which law gives each value asked for, and which current, voltage, force or length belongs in it"),
  compute: z.string().describe("The whole calculation, lines separated by ';', ending with the line that gives everything the question asks for"),
});

/** What a calculation came to: numbers in SI, or a formula. */
interface Result {
  numbers: number[];
  /** The numbers as shown, for a route that worked without units. */
  shown?: number[];
  formula?: string;
}

/** Every value of the shorter list is in the longer one. */
export function agrees(a: number[], b: number[]): boolean {
  const [few, many] = a.length <= b.length ? [a, b] : [b, a];
  return few.length > 0 && few.every((x) => many.some((y) => alike(x, y)));
}

const alike = (x: number, y: number) => Math.abs(x - y) <= Math.max(0.01 * Math.abs(y), 1e-12);

/** Which values of an answer a second calculation confirms. One of three is not all three. */
export function confirmed(mine: { numbers: number[]; shown?: number[] }, vote: { numbers: number[]; shown?: number[] }): number[] {
  return mine.numbers.flatMap((x, i) => (vote.numbers.some((y) => alike(x, y) || (mine.shown?.[i] !== undefined && alike(mine.shown[i], y))) || vote.shown?.some((y) => alike(x, y)) ? [i] : []));
}

/** The same answer, reached twice. Formulas are compared by SymPy, piece by piece. */
async function sameResult(a: Result, b: Result): Promise<boolean> {
  if (!a.formula && !b.formula) return agrees(a.numbers, b.numbers) || (a.shown !== undefined && agrees(a.shown, b.numbers)) || (b.shown !== undefined && agrees(a.numbers, b.shown));
  if (!a.formula || !b.formula) return false;
  const pieces = (t: string) => t.replace(/[[\]]/g, "").split(/,(?![^(]*\))/).map((x) => x.trim()).filter(Boolean);
  const [x, y] = [pieces(a.formula), pieces(b.formula)];
  if (x.length !== y.length || x.length > 9) return false;
  for (let i = 0; i < x.length; i++) if (x[i] !== y[i] && (await symbolicEqual(x[i], y[i])) !== true) return false;
  return true;
}

type Vote = Result & { code: string; says: string };

/** The problem worked out again from nothing, without seeing the first solution. */
async function anotherRoute(cfg: ProviderConfig, raw: Raw, problem: string, temperature: number, signal?: AbortSignal): Promise<Vote | null> {
  try {
    const { compute: code } = await chatJson(
      cfg,
      [
        { role: "system", content: `You turn problems into input for a calculator. First be clear which formula applies and what every number means.\n${SYSTEM.slice(SYSTEM.indexOf(LANGUAGE_AT))}\nReply with "plan", then "compute". The plan holds no worked-out numbers.` },
        { role: "user", content: `${problem}${raw.find ? `\n\nThe last line gives all of this, as one list when it is more than one value: ${raw.find}` : ""}` },
      ],
      Route,
      { think: false, temperature, signal, maxTokens: SHORT },
    );
    const say = dialect(problem);
    const route = { lines: linesOf(code).map(say), unit: raw.final.unit };
    oncePercent([route], problem);
    const { lines } = route;
    if (!lines.length || lines.some((l) => typedNumbers(l, problem).length)) return null;
    const all = [...givenLines(raw, lines, lines, say), ...lines].slice(0, 40);
    const program = await Program.start(all, problem, [raw.final.unit], notGiven(raw.givens, all, problem));
    let last: Value | null = null;
    all.forEach((l, i) => (last = program.next(l, i === all.length - 1 ? raw.final.unit && say(`1 ${raw.final.unit}`).slice(2) : undefined, () => []).value));
    const v = last as Value | null;
    if (!v || (!v.numbers.length && !v.formula)) return null;
    // A name that came back as itself was never worked out.
    if (v.formula && /^\[?\s*[A-Za-z]\w*\s*\]?$/.test(v.formula)) return null;
    // "40 V - 800" with nothing for V is no answer, however often it comes out.
    if (v.formula && openLetters(v.formula, problem).length) return null;
    return { code, numbers: v.numbers, shown: v.shown, formula: v.formula, says: v.text };
  } catch (e) {
    if (signal?.aborted) throw e;
    return null;
  }
}

/**
 * The calculator cannot tell when the wrong formula was used. So the problem
 * is worked out again from scratch; when that disagrees, two more tries vote,
 * and the solution gets one chance to put itself right.
 */
async function crossCheck(cfg: ProviderConfig, raw: Raw, problem: string, best: Verified, redo: (note: string) => Promise<Verified | null>, follow: (code: string) => Promise<Verified>, signal?: AbortSignal, onStage: (text: string) => void = () => {}): Promise<Verified> {
  const result = ({ solution: s }: Verified): Result | null => {
    const one = s.answerCheck?.computed;
    if (s.answerExpr) return { numbers: [], formula: s.answerExpr };
    if (s.answerValues) return { numbers: s.answerValues, shown: s.answerShown };
    return one ? { numbers: [one.value] } : null;
  };
  const mine = result(best);
  const broken = (v: Verified) => v.problems.filter((p) => !p.startsWith(ROUTES));
  /** The whole solution once more, for what a correction of single lines did not cure. */
  const rewritten = async (right?: Result): Promise<Verified> => {
    if (!broken(best).length) return best;
    onStage("Writing the steps again, without the mistake…");
    const next = await redo(best.problems.slice(0, 8).join("\n"));
    if (!next || (best.solution.answerCheck && !next.solution.answerCheck)) return best;
    const now = result(next);
    if (right && !(now && (await sameResult(now, right)) && now.numbers.length >= right.numbers.length)) return best;
    return next.problems.length < best.problems.length ? next : best;
  };
  // An answer in words: nothing to calculate twice.
  if (!mine && best.problems.length === 0) return best;
  // A fresh calculation that agrees outvotes a second route that did not.
  const settled = (v: Verified): Verified => {
    const problems = v.problems.filter((p) => !p.startsWith(ROUTES));
    if (problems.length === v.problems.length) return v;
    const { issues: _, ...solution } = v.solution;
    void _;
    return { problems, solution: { ...solution, verified: problems.length === 0 && v.solution.answerCheck !== null, ...(problems.length > 0 && { issues: problems }) } };
  };
  const unsure = (issue: string): Verified => ({ problems: [...best.problems, issue], solution: { ...best.solution, verified: false, issues: [...best.problems, issue] } });
  // Without the engine no second calculation can run: do not spend three more answers from the model to find that out.
  if (!(await compute(["1"]))) return best.problems.length ? rewritten() : unsure("The maths engine is not running, so nothing confirms this one.");
  const votes: Vote[] = [];
  let careful: (typeof votes)[number] | undefined;
  const sure = new Set<number>();
  for (const temperature of [0.2, 0.7, 0.9]) {
    onStage(votes.length ? "The two ways disagree. Working it out once more…" : "Working it out a second way, to be sure…");
    const vote = await anotherRoute(cfg, raw, problem, temperature, signal);
    if (!vote) continue;
    if (mine && mine.numbers.length >= vote.numbers.length && (await sameResult(mine, vote))) {
      // One value of the three that were asked for does not confirm the other two.
      confirmed(mine, vote).forEach((i) => sure.add(i));
      if (mine.formula || sure.size === mine.numbers.length) return settled(await rewritten(vote));
      continue;
    }
    for (const v of votes) if (v.numbers.length === vote.numbers.length && (await sameResult(v, vote))) careful = v;
    if (careful) break;
    votes.push(vote);
  }
  if (!careful && votes.length && !mine) {
    // One calculation that ran is worth more than steps without a result.
    const shown = await follow(votes[0].code);
    const issue = "Only one calculation gave a result, so nothing confirms it.";
    return { problems: [issue], solution: { ...shown.solution, verified: false, issues: [...shown.problems, issue] } };
  }
  if (!careful && !votes.length && sure.size) return unsure("A second calculation confirms only part of this answer.");
  // The check inside the solution often repeats its own mistake, so it does not count as a second calculation.
  if (!careful && !votes.length) return best.problems.length ? rewritten() : unsure("A second, separate calculation did not succeed, so nothing confirms this one.");
  if (!careful) return unsure(`Working it out again gave something else: ${votes.map((v) => v.says.slice(0, 80)).join("; ")}.`);
  onStage("Writing the steps again, without the mistake…");
  const next = await redo(`Working the problem out independently gives ${careful.says.slice(0, 200)}, with this calculation:\n${careful.code}\n${mine ? `Your steps give ${mine.formula ?? (mine.shown ?? mine.numbers).slice(0, 9).join(", ")}.` : "Your steps give no value."} Two separate attempts got this, so your steps are probably wrong. Write the steps so that they follow this calculation, and explain each one.${broken(best).length ? `\n${broken(best).slice(0, 4).join("\n")}` : ""}`);
  const now = next && result(next);
  if (next && now && (now.numbers.length >= careful.numbers.length || !wantsSeveral(problem)) && (await sameResult(now, careful)) && next.problems.every((p) => p.startsWith(ROUTES))) return settled(next);
  // Two calculations made separately agree: show theirs rather than steps that lead elsewhere.
  const plain = await follow(careful.code);
  if (plain.problems.length === 0) return plain;
  // They worked out one of the values asked for, and these steps came to something that cannot be right: everyPart fetches the others.
  if (broken(best).length && plain.solution.answerCheck && plain.problems.every((p) => p.includes("asks for more than one value"))) return plain;
  return unsure(`Two independent calculations give ${careful.says.slice(0, 200)} instead, from "${careful.code}".`);
}

/** Volts, newtons and metres are for the calculator, whatever the model calls the problem. */
export function measured(problem: string): boolean {
  if (/\b(?:explain|prove|show that|design|derive|trace|write|why|discuss|compare|algorithm|pseudocode|query|sql|schedul\w*|process(?:es)?)\b/i.test(problem)) return false;
  return (problem.match(/\d\s*(?:[kMmµu]?(?:VA|Hz|Pa|[VAWNJFHΩ])|[km]?ohms?|k?g|K|°\s?C|[kcm]?m(?:\s*\^?\s*[234²³])?|rpm|mol|bar|kmph|mph)(?![A-Za-z])/g) ?? []).length >= 2;
}

/**
 * Backprop, attention, information gain: a small model takes these for reasoning and does the sums
 * in its head, where the third decimal goes wrong. The calculator knows sigmoid and softmax.
 */
export function numeric(problem: string): boolean {
  if (/\b(?:explain|prove|show that|design|derive|why|discuss|compare|pseudocode|write)\b/i.test(problem)) return false;
  return /\b(?:gradients?|forward (?:and backward )?pass|back-?prop\w*|softmax|sigmoid|relu|attention|information gain|entropy|gini|covariance|principal component|eigen\w+|convolution|availability|throughput|dL\/d\w+)\b/i.test(problem) && (problem.match(/\d+(?:\.\d+)?/g)?.length ?? 0) >= 4;
}

/** A textbook algorithm: the model reads the input, code does the rest. Null when that does not work out. */
async function runAlgorithm(cfg: ProviderConfig, problem: string, signal: AbortSignal | undefined, onStage: (text: string) => void): Promise<Solution | null> {
  const algorithm = algorithmFor(problem);
  if (!algorithm) return null;
  onStage("Reading the numbers out of the question, then running the algorithm…");
  try {
    const read = (extra: ChatMessage[] = []) =>
      chatJson(
        cfg,
        [
          { role: "system", content: `The question wants ${algorithm.name} carried out. Copy its input into the fields, exactly as the question gives it. Do not solve anything: every number you write is one that stands in the question.` },
          { role: "user", content: problem },
          ...extra,
        ],
        algorithm.schema,
        { think: false, temperature: 0, signal, maxTokens: 2000 },
      );
    let input = algorithm.read?.(problem) ?? (await read());
    const odd = inventedNumbers(input, problem);
    if (odd.length || !algorithm.run(input, problem)) {
      input = await read([
        { role: "assistant", content: JSON.stringify(input) },
        { role: "user", content: odd.length ? `${odd.join(", ")}: not in the question. You worked something out or changed a sign. Copy the numbers of the question as they stand.` : "That does not fit together: a part of the question was left out, or put in the wrong place. Read it again and put in every part, the last one too." },
      ]);
      if (inventedNumbers(input, problem).length) return null;
    }
    const t = algorithm.run(input, problem);
    if (!t) return null;
    return {
      problem,
      givens: t.givens,
      find: "",
      concept: t.concept,
      steps: t.steps.map((s) => ({ ...s, check: t.sure ? { ok: true } : null })),
      answer: t.answer,
      answerCheck: null,
      verified: t.sure,
      // Nothing to compare a typed number with: the answer is a table or a path.
      reasoned: true,
      ...(!t.sure && { issues: ["The input could not be found word for word in the question. Compare what was read with it."] }),
    };
  } catch (e) {
    if (signal?.aborted) throw e;
    return null;
  }
}

const Parts = z.object({
  parts: z.array(z.object({ label: z.string().describe("What it is, in the words of the question"), value: z.string().describe("The name from the calculation that holds it, or a short expression of such names") })).min(1).max(8),
});

/** "Give the weights and the output" and only the output was shown: the rest is in the steps, so fetch it. */
async function everyPart(cfg: ProviderConfig, s: Solution, problem: string, signal?: AbortSignal): Promise<Solution> {
  if (s.verified || s.reasoned || s.missing || !wantsSeveral(problem)) return s;
  const say = dialect(problem);
  const steps = s.steps.flatMap((x) => (x.result ? linesOf(x.compute ?? "") : [])).map(say);
  const named = new Set(steps.flatMap((l) => /^\s*([A-Za-z]\w*)\s*=(?!=)/.exec(l)?.[1] ?? []));
  const givens = s.givens.flatMap((g) => givenLine(g.symbol, say(g.value)) ?? []).filter((l) => !named.has(l.split(" = ")[0]));
  const lines = [...givens, ...steps];
  if (named.size < 2 || lines.length > 34) return s;
  try {
    const { parts } = await chatJson(
      cfg,
      [
        { role: "system", content: "A calculation is done. List every value the question asks for, in its order, each with the name that holds it. Item 0 of a list x is x[0], and column 0 of a matrix V is transpose(V)[0]. Use only names from the calculation. No numbers of your own." },
        { role: "user", content: `Question: ${problem}\n\nCalculation:\n${s.steps.filter((x) => x.result).map((x) => `${x.compute}   gives ${x.result!.slice(0, 160)}`).join("\n")}` },
      ],
      Parts,
      { think: false, temperature: 0, signal, maxTokens: 600 },
    );
    const wanted = parts.map((p) => p.value.trim());
    if (wanted.length < 2 || wanted.some((v) => isLiteral(v) || /=(?!=)/.test(v))) return s;
    const program = await Program.start([...lines, ...wanted], problem, []);
    lines.forEach((l) => program.next(l, undefined, () => []));
    const defined = new Set([...named, ...givens.map((l) => l.split(" = ")[0])]);
    const values = wanted.map((v) => program.next(v, undefined, (l) => undefinedNames(l, defined, new Set())).value);
    if (values.some((v) => !v || v.formula)) return s;
    const issues = s.issues?.filter((i) => !i.includes("asks for more than one value"));
    const numbers = values.flatMap((v) => v!.numbers);
    return {
      ...s,
      answer: parts.map((p, i) => `${p.label}: $${airy(values[i]!.latex)}$`).join("\n\n"),
      answerValues: numbers,
      answerShown: values.flatMap((v) => v!.shown),
      answerUnits: undefined,
      answerUnit: undefined,
      answerExpr: undefined,
      issues: issues?.length ? issues : undefined,
    };
  } catch (e) {
    if (signal?.aborted) throw e;
    return s;
  }
}

export async function solveProblem(cfg: ProviderConfig, problem: string, context = "", signal?: AbortSignal, onStage: (text: string) => void = () => {}): Promise<Solution> {
  const traced = await runAlgorithm(cfg, problem, signal, onStage);
  if (traced) return traced;
  if (asksGrowth(problem) || isTrace(problem)) {
    const rule = masterTheorem(problem);
    const known = rule ? `Worked out exactly by rule: the bound is $${rule.bound}$, because ${rule.why}. Explain how to get there and end with this bound.` : "";
    const thought = await reasoned(cfg, problem, context, signal, onStage, known);
    // The rule has the last word.
    if (thought) return rule ? { ...thought, answer: `$T(n) = ${rule.bound}$, because ${rule.why}.` } : thought;
  }
  onStage("Writing the steps, then running each one through the calculator…");
  const messages = [
    { role: "system" as const, content: SYSTEM + (context ? `\n\nPassages from the student's material, for notation only when relevant:\n${context}` : "") },
    { role: "user" as const, content: problem },
  ];
  const write = (temperature?: number) => chatJson(cfg, messages, SolveOut, { think: false, signal, maxTokens: STEPS, temperature });
  let raw: Raw = await write().catch((e: Error) => {
    if (signal?.aborted || e.message !== CUT_OFF) throw e;
    onStage("That went in circles. Starting again…");
    return write(0.7);
  });
  if (raw.kind === "reasoning" && (measured(problem) || numeric(problem))) {
    const again = [...messages, { role: "user" as const, content: 'This is a calculation: every value asked for has to come out of "compute".' }];
    raw = await chatJson(cfg, again, SolveOut.extend({ kind: z.literal("calculation") }), { think: false, signal, maxTokens: STEPS }).catch((e: Error) => {
      if (signal?.aborted) throw e;
      return raw;
    });
  }
  if (raw.kind === "reasoning") {
    const thought = await reasoned(cfg, problem, context, signal, onStage);
    if (thought) return thought;
  }
  let best = await work(raw, problem);
  // No correction finds a value that the problem does not give.
  if (best.solution.missing) return best.solution;
  const redo = async (notes: string): Promise<{ raw: Raw; result: Verified } | null> => {
    const fixed = await chatJson(
      cfg,
      [
        ...messages,
        { role: "assistant", content: JSON.stringify(raw) },
        { role: "user", content: `Problems found when running your steps:\n${notes}\nCorrect them. Reply with the full corrected JSON.` },
      ],
      SolveOut,
      { think: false, signal },
    ).catch((e: Error) => {
      if (signal?.aborted) throw e;
      return null; // keep what there is, marked as not checked
    });
    return fixed && { raw: fixed, result: await work(fixed, problem) };
  };
  const mend = async (notes: string): Promise<{ raw: Raw; result: Verified } | null> => {
    const patch = await chatJson(
      cfg,
      [
        ...messages,
        { role: "assistant", content: JSON.stringify(raw) },
        { role: "user", content: `Problems found when running your steps:\n${notes}\nSend only the corrections: the steps whose "compute" has to change, and the parts of "final" that change. Everything else stays as it is.` },
      ],
      Patch,
      { think: false, signal, maxTokens: SHORT },
    ).catch((e: Error) => {
      if (signal?.aborted) throw e;
      return null;
    });
    const fixed = patch && patched(raw, patch);
    return fixed && { raw: fixed, result: await work(fixed, problem) };
  };
  // Tell the model which lines the calculator could not use. When that does not leave fewer problems, asking again seldom does.
  for (let round = 0; round < 2 && best.problems.some((p) => !p.startsWith(ROUTES)); round++) {
    onStage("The calculator could not use a step. Correcting it…");
    const next = await mend(best.problems.slice(0, 8).join("\n"));
    if (!next || next.result.problems.length > best.problems.length || (best.solution.answerCheck && !next.result.solution.answerCheck)) break;
    const fewer = next.result.problems.length < best.problems.length;
    raw = next.raw;
    best = next.result;
    if (!fewer) break;
  }
  /** The calculation itself as the steps, one line each. */
  const follow = (code: string) => {
    // "x = a + b; x = 1 + 2": only the second says something.
    const all = linesOf(code);
    const left = (l: string) => /^\s*([A-Za-z]\w*)\s*=(?!=)/.exec(l)?.[1];
    const lines = all.filter((l, i) => !(left(l) && left(all[i + 1] ?? "") === left(l) && !new RegExp(`=.*(?<!\\w)${left(l)}(?!\\w)`).test(all[i + 1])));
    const last = lines.pop() ?? "";
    const name = /^\s*([A-Za-z]\w*)\s*=(?!=)/.exec(last)?.[1];
    const steps = (name || lines.length === 0 ? [...lines, last] : lines).map((l, i) => ({ title: `Line ${i + 1} of the calculation`, explain: i === 0 ? raw.concept : "", compute: l }));
    return work({ ...raw, steps, final: { names: [], compute: name ?? last } }, problem);
  };
  const checked = (await crossCheck(cfg, raw, problem, best, async (note) => (await redo(note))?.result ?? null, follow, signal, onStage)).solution;
  // Nothing the calculator could use came out of it: thinking beats a broken calculation.
  const unknown = checked.verified ? [] : neverGiven(checked, problem);
  if (unknown.length) return { ...checked, missing: unknown.map((n) => `a value for ${n}`) };
  return checked.answerCheck || (checked.verified && !checked.issues) ? unitTold(await askUnit(cfg, await everyPart(cfg, checked, problem, signal), problem, signal)) : ((await reasoned(cfg, problem, context, signal, onStage)) ?? checked);
}

/** What a time came out in when the calculation turned a year or a month of days into it, such as 365 * 24 * 3600. */
export function spanUnit(code: string): string | null {
  const factors = (code.match(/(?<![\w.])\d+(?:\.\d+)?(?![\w.])/g) ?? []).map(Number);
  const has = (...n: number[]) => n.some((x) => factors.includes(x));
  const sixties = factors.filter((x) => x === 60).length;
  if (/\/\s*\(?\s*(?:24|60|1440|3600|86400|8760)(?!\d)/.test(code) || !has(365, 366, 360, 30, 7, 8760, 525600, 31536000, 86400, 1440, 720)) return null;
  if (has(31536000, 86400, 3600) || sixties >= 2) return "s";
  if (has(525600, 1440) || sixties === 1) return "min";
  if (has(8760, 720, 24)) return "h";
  return has(365, 366, 360, 30, 7) ? "\\text{days}" : null;
}

/** Where the calculation does not say in which unit a time came out, the model reads it from the steps. That earns no tick. */
async function askUnit(cfg: ProviderConfig, s: Solution, problem: string, signal?: AbortSignal): Promise<Solution> {
  const lacking = unitTold(s);
  if (lacking.issues?.length === s.issues?.length) return s;
  try {
    const { unit } = await chatJson(
      cfg,
      [
        { role: "system", content: "A calculation was done with plain numbers. Say in which unit of time its result is, from the units of the numbers that went in. Bits divided by bits per second are seconds." },
        { role: "user", content: `Question: ${problem}\n\nCalculation:\n${s.steps.filter((x) => x.result).map((x) => `${x.explain.slice(0, 200)}\n${x.compute} gives ${x.result!.slice(0, 100)}`).join("\n")}\n\nResult: ${s.answer}` },
      ],
      z.object({ unit: z.enum(["ns", "us", "ms", "s", "min", "h", "days", "years", "not clear"]) }),
      { think: false, temperature: 0, signal, maxTokens: 60 },
    );
    if (unit === "not clear") return s;
    const told = unitTold(s, unit === "us" ? "\\mu s" : unit === "days" || unit === "years" ? `\\text{${unit}}` : unit);
    return { ...told, verified: false, issues: [...(s.issues ?? []), "The calculator worked without units. The unit of the time was read from the steps, so check it."] };
  } catch (e) {
    if (signal?.aborted) throw e;
    return s;
  }
}

/** "downtime = 34686": seconds or minutes? The calculation tells, or the answer gets no tick. */
export function unitTold(s: Solution, known?: string): Solution {
  let lost = "";
  const code = s.steps.map((x) => x.compute ?? "").filter((c) => /\d/.test(c));
  const unit = known ?? (/\b(?:hours?|minutes?|seconds?|days?)\b|\d\s*(?:h|min|s|ms)\b/i.test(s.givens.map((g) => (/^\s*(?:365|366|360|30|7)\D/.test(g.value) ? "" : g.value)).join(" ")) ? null : spanUnit(code.join(" ; ")));
  const parts = s.answer.split(/(,\\; |\n\n)/).map((part) => {
    const at = /[=:](?!=)/.exec(part);
    const label = at ? /(?<![a-z])(?:down)?(?:time|duration|delay|latency)(?![a-z]*\s*(?:constant|complexity|step|s\b))/i.exec(part.slice(0, at.index).replace(/_/g, " ")) : null;
    if (!at || !label) return part;
    const value = part.slice(at.index + 1);
    // Letters that are no command: a unit, or a formula.
    if (!/\d/.test(value) || /[A-Za-z\u00b5\u03bc]/.test(value.replace(/\\(?:d?frac|times|approx|cdot|left|right)(?![a-z])/g, ""))) return part;
    if (!unit) {
      lost ||= label[0].toLowerCase();
      return part;
    }
    return /\$\s*$/.test(part) ? part.replace(/\$\s*$/, `\\ \\mathrm{${unit}}$`) : `${part}\\ \\mathrm{${unit}}`;
  });
  return lost ? { ...s, verified: false, issues: [...(s.issues ?? []), `The calculator gave the ${lost} without a unit. The steps show which one it is in.`] } : { ...s, answer: parts.join("") };
}

const Reasoned = z.object({
  problem: z.string().describe("The problem restated clearly"),
  find: z.string().describe("What to find"),
  concept: z.string().describe("The key idea or method, in one sentence (this is the first hint)"),
  steps: z.array(z.object({ title: z.string(), explain: z.string().describe("Markdown: the work of this step in full: the table, trace, query or argument, with its result") })).min(1),
  answer: z.string().describe("Markdown: the complete final answer, with every value or the whole query or code that was asked for"),
});

/** Traces, SQL, proofs and schedules: nothing to calculate, so the model takes its time, and the page says that no calculator checked it. */
async function reasoned(cfg: ProviderConfig, problem: string, context: string, signal: AbortSignal | undefined, onStage: (text: string) => void, known = ""): Promise<Solution | null> {
  onStage("This one needs reasoning rather than a calculator. Thinking it through, which can take a few minutes…");
  try {
    const r = await chatJson(
      cfg,
      [
        { role: "system", content: `You solve problems step by step like a good textbook. Show the work itself in every step: the filled-in table of a dynamic programme, the timeline of a schedule, the running query, each line of a proof. Do sums one at a time and check the final answer against the problem before you give it. At most 8 steps. LaTeX between $ signs for maths, fenced blocks for code and SQL, Markdown tables for traces.${context ? `\n\nPassages from the student's material, for notation only when relevant:\n${context}` : ""}` },
        { role: "user", content: known ? `${problem}\n\n${known}` : problem },
      ],
      Reasoned,
      // With the result known, only the explanation is left to write.
      { think: !known, signal },
    );
    return { problem: r.problem, givens: [], find: r.find, concept: typeset(r.concept), steps: r.steps.map((s) => ({ ...s, check: null })), answer: r.answer, answerCheck: null, verified: false, reasoned: true };
  } catch (e) {
    if (signal?.aborted) throw e;
    return null;
  }
}

export interface AnswerVerdict {
  ok: boolean;
  reason?: string;
  /** Neither right nor wrong: it could not be compared, or our own answer is not certain. */
  unsure?: boolean;
}

const UNSURE = "My own answer to this one is not confirmed, so compare the steps before you change yours.";

/** What is off about a value, without giving the right one away. */
function slip(expected: number, given: number): string {
  if (closeEnough(-expected, given)) return "Check the sign.";
  const ratio = Math.abs(given / expected);
  const power = Math.round(Math.log10(ratio));
  if (Number.isFinite(power) && power !== 0 && closeEnough(ratio, 10 ** power)) return "The digits are right but the size is not. Check the units and prefixes.";
  return "That is not the value the steps lead to.";
}

/** Check a student's final answer: numbers with units, lists and matrices, or algebra via SymPy. */
export async function checkFinalAnswer(solution: Solution, given: string): Promise<AnswerVerdict> {
  const v = await compareAnswer(solution, given);
  // Calling a right answer wrong is worse than saying "I am not sure".
  return v.ok || solution.verified || v.unsure ? v : { ok: false, unsure: true, reason: `That is not what my steps give. ${UNSURE}` };
}

async function compareAnswer(solution: Solution, given: string): Promise<AnswerVerdict> {
  if (solution.reasoned) return { ok: false, unsure: true, reason: "This answer is in words, so I cannot check it automatically. Compare it with the last step." };
  const values = solution.answerValues;
  if (values && values.length > 1) {
    const mine = numbersIn(given);
    if (mine.length < values.length) return { ok: false, unsure: true, reason: `The answer has ${values.length} values and I can read ${mine.length} in yours. Write all of them, separated by commas.` };
    const match = (want: number[]) => {
      const close = (x: number, y: number) => (solution.answerUnits ? closeEnough(x, y) : near(x, y));
      const inOrder = want.every((v, i) => close(mine[i], v));
      const anyOrder = mine.length === want.length && want.every((v) => mine.some((x) => close(x, v))) && mine.every((x) => want.some((v) => close(x, v)));
      // The order matters in a matrix, not for two roots.
      return inOrder || (anyOrder && want.length <= 3);
    };
    if (match(values) || (solution.answerShown && match(solution.answerShown))) return { ok: true };
    const right = values.filter((v, i) => near(mine[i], v) || (solution.answerShown && near(mine[i], solution.answerShown[i]))).length;
    return { ok: false, reason: `${right} of the ${values.length} values are right.` };
  }
  // Compare with the calculator's value when there is one, not the model's wording.
  const expected = solution.answerCheck?.ok ? solution.answerCheck.computed : undefined;
  const numeric: CheckResult = solution.answerExpr ? { ok: false, reason: "Could not compare as a number" } : expected ? checkAgainst(expected, given) : checkAnswer(solution.answer, given);
  if (numeric.ok) return { ok: true };
  if (numeric.computed && numeric.claimed) {
    const [want, got] = [numeric.computed, numeric.claimed];
    const unit = parseUnit(solution.answerUnit);
    if (unit && !got.unit) {
      // A bare number is meant in the unit the answer is shown in.
      const shown = (want.value - (unit.celsius ? 273.15 : 0)) / unit.factor;
      if (closeEnough(shown, got.value)) return want.unit ? { ok: true, reason: `Write the unit too: ${unit.label}.` } : { ok: true };
      return { ok: false, reason: slip(shown, got.value) };
    }
    if (want.unit !== got.unit) return { ok: false, reason: "The unit does not belong to what is asked for." };
    return { ok: false, reason: slip(want.value, got.value) };
  }
  const side = (t: string) => latexToPlain(t).replace(/^[^=]*=\s*/, "");
  const sym = await symbolicEqual(solution.answerExpr ?? side(solution.answer), side(given));
  if (sym !== null) return sym ? { ok: true } : { ok: false, reason: "That expression is not equivalent to the answer." };
  return { ok: false, unsure: true, reason: "I could not check that automatically. Compare it with the answer in the last step." };
}

/* ---------- check handwritten or typed working ---------- */

const WorkOut = z.object({
  lines: z.array(
    z.object({
      line: z.string().describe("The student's line of working, as written"),
      reference: z.string().optional().describe("What the reference has at this point, in a few words"),
      ok: z.boolean().describe("true when the line agrees with the reference or is right in its own way. Short or informal wording is fine"),
      issue: z.string().describe("If wrong: what exactly is wrong (do not give the fix). Empty if ok"),
    }),
  ),
  firstError: z.number().int().describe("Index of the first wrong line, or -1 if all correct"),
  hint: z.string().describe("One hint to fix the first error, without giving the answer"),
});
export type WorkCheck = z.infer<typeof WorkOut>;

export async function checkWorking(cfg: ProviderConfig, solution: Solution, working: string): Promise<WorkCheck> {
  // One verdict for every line, or a mistake in a line that was skipped goes unseen.
  const written = working.split("\n").map((l) => l.trim()).filter(Boolean);
  const count = written.length;
  const judge = (of: string[]) =>
    chatJson(
      cfg,
      [
        {
          role: "system",
          content:
            `Compare the student's working with the ${solution.verified ? "verified" : "reference"} solution line by line.${solution.verified ? "" : " The reference was not fully checked, so if the student disagrees with it, work the line out yourself before calling it wrong."} Find the FIRST line where their working goes wrong (wrong formula, algebra slip, unit error, arithmetic). Judge their method on its own merits; a different valid method is fine. In the issue and hint fields, say WHAT kind of mistake it is and where, but never state the correct value, result or answer: the student must fix it themselves.`,
        },
        {
          role: "user",
          content: `Problem: ${solution.problem}\nReference answer: ${solution.answer}\nReference steps:\n${solution.steps
            .map((s, i) => `${i + 1}. ${s.title}: ${s.explain}${s.result ? ` = ${s.result}` : ""}`)
            .join("\n")}\n\nStudent's working, ${count} line${count === 1 ? "" : "s"}${of.length < count ? `:\n${written.join("\n")}\n\nThe lines before are judged already. Judge only these ${of.length}` : ". Judge each one"}, in this order:\n${of.join("\n")}`,
        },
      ],
      of.length <= 40 ? WorkOut.extend({ lines: WorkOut.shape.lines.length(of.length) }) : WorkOut,
      // Comparing lines with a verified solution needs no long reasoning; with
      // thinking on, local models were 10-30x slower and sometimes timed out.
      { think: false },
    );
  const r = await judge(written);
  let lines = r.lines.map(({ line, ok, issue }) => ({ line, ok, issue }));
  if (count <= 40) {
    // A long table makes a small model go round: it judges the first lines again in place of the last.
    const lost = written.flatMap((l, i) => (sameLine(l, lines[i].line) ? [] : [i]));
    lines = written.map((line, i) => ({ ...lines[i], line }));
    if (lost.length) {
      const again = lost.length < count ? (await judge(lost.map((i) => written[i]))).lines : [];
      for (const [k, i] of lost.entries()) {
        const l = again[k];
        const ok = l && sameLine(written[i], l.line) ? l.ok : await seemsRight(cfg, solution, lines, i);
        lines[i] = { line: written[i], ok, issue: ok ? "" : l?.issue || "This does not fit the solution." };
      }
    }
  }
  // What the checked table settles needs no opinion, and no second look.
  const settled = solution.verified ? alongTable(written, solution) : [];
  if (solution.verified)
    lines.forEach((l, i) => {
      if (settled[i] === false) lines[i] = { ...l, ok: false, issue: "This does not agree with what happens at this point of the table." };
      else if (settled[i]) lines[i] = { ...l, ok: true, issue: "" };
      else if (deniedBy(l.line, solution)) {
        settled[i] = false;
        lines[i] = { ...l, ok: false, issue: "This is not the page that the rule throws out here." };
      } else if (!l.ok && statedIn(l.line, solution)) lines[i] = { ...l, ok: true, issue: "" };
    });
  // Being told that a right line is wrong is the worst a marker can do, so the first wrong line gets a second look.
  for (let looks = 0; looks < 6; looks++) {
    const at = lines.findIndex((l) => !l.ok);
    if (at < 0 || settled[at] === false || !(await seemsRight(cfg, solution, lines, at))) break;
    lines[at] = { ...lines[at], ok: true, issue: "" };
  }
  const first = lines.findIndex((l) => !l.ok);
  return redactAnswers({ lines, firstError: first, hint: first < 0 ? "" : r.hint || lines[first].issue }, solution);
}

/** The line a model copied is the one the student wrote, give or take the notation. */
export function sameLine(a: string, b: string): boolean {
  const parts = (t: string) => t.toLowerCase().replace(/\\[a-z]+/g, " ").match(/[a-z]+|\d+(?:\.\d+)?/g) ?? [];
  const [x, y] = [parts(a), parts(b)];
  if (!x.length || !y.length) return a.trim() === b.trim() || !x.length;
  const left = [...y];
  const shared = x.filter((p) => left.includes(p) && left.splice(left.indexOf(p), 1)).length;
  return shared / Math.max(x.length, y.length) >= 0.7;
}

/** "2 replaces 7, 4 faults" and the reference has a row with just that: right, and no model needs to be asked. */
export function statedIn(line: string, solution: Pick<Solution, "steps">): boolean {
  const plain = (t: string) => ` ${t.toLowerCase().replace(/[*`$|]/g, " ").replace(/[,;.](?!\d)/g, " , ").replace(/\s+/g, " ").trim()} `;
  const claims = plain(line).split(" , ").map((c) => c.trim()).filter(Boolean);
  if (!claims.length || claims.join("").length < 6 || !/\d/.test(line)) return false;
  return solution.steps.some((s) => `${s.explain}\n${s.result ?? ""}`.split("\n").some((row) => claims.every((c) => plain(row).includes(` ${c} `))));
}

/** Lines about page faults, followed along the reference table: right, wrong, or nothing said when a line is not understood. */
export function alongTable(written: string[], solution: Pick<Solution, "steps">): (boolean | undefined)[] {
  const out: (boolean | undefined)[] = written.map(() => undefined);
  let faults = 0;
  const events = solution.steps
    .flatMap((s) => s.explain.split("\n"))
    .flatMap((row) => {
      const m = /^\|\s*(\w+)\s*\|.*\|\s*(hit|\*\*fault\*\*[^|]*?)\s*\|\s*$/.exec(row);
      if (!m) return [];
      const hit = m[2] === "hit";
      if (!hit) faults++;
      return [{ page: m[1], hit, out: /replaces (\w+)/.exec(m[2])?.[1], faults }];
    });
  let at = 0;
  for (const [i, raw] of written.entries()) {
    const line = raw.toLowerCase().replace(/[*`$]/g, "").replace(/\.\s*$/, "").trim();
    const swap = /^(\d+) replaces (\d+)(?:,? (?:so )?(\d+) faults?(?: so far)?)?$/.exec(line);
    const list = /^(\d+(?:(?:\s*,\s*(?:and\s+)?|\s+and\s+)\d+)*) (?:is|are) (?:an? )?(?:(\d+) )?(hit|fault)s?(?:,? (?:so )?(\d+) faults?(?: so far)?)?$/.exec(line);
    if (!swap && !list) break;
    const pages = swap ? [swap[1]] : list![1].match(/\d+/g)!;
    const here = (from: number) => pages.every((p, k) => events[from + k]?.page === p);
    // Hits are often left out of a working.
    let from = at;
    while (!here(from) && events[from]?.hit) from++;
    if (!here(from)) break;
    const met = events.slice(from, from + pages.length);
    const total = swap ? swap[3] : list![4];
    const ok =
      (swap ? met[0].out === swap[2] : met.every((e) => e.hit === (list![3] === "hit")) && (!list![2] || Number(list![2]) === pages.length)) &&
      (total === undefined || Number(total) === met[met.length - 1].faults);
    out[i] = ok;
    // After a mistake the student may go on from it, so the table says no more.
    if (!ok) break;
    at = from + pages.length;
  }
  return out;
}

/** "4 replaces 3" where the reference table never has that: wrong, whatever the model makes of it. */
export function deniedBy(line: string, solution: Pick<Solution, "steps">): boolean {
  const swaps = (t: string) => [...t.matchAll(/(\w+) replaces (\w+)/gi)].map((m) => `${m[1]}>${m[2]}`.toLowerCase());
  const known = new Set(solution.steps.flatMap((s) => swaps(s.explain)).filter((x) => /\d/.test(x)));
  return known.size > 0 && swaps(line).some((x) => /^\d+>\d+$/.test(x) && !known.has(x));
}

const Look = z.object({
  student: z.string().describe("What the line claims: each number, name and event in it"),
  reference: z.string().describe("The same things as the reference has them, copied from its row or step"),
  differs: z.string().describe("What is different between the two, or 'nothing'"),
  right: z.boolean().describe("true when nothing that matters is different"),
});

async function seemsRight(cfg: ProviderConfig, solution: Solution, lines: { line: string }[], at: number): Promise<boolean> {
  if (solution.verified && statedIn(lines[at].line, solution)) return true;
  try {
    const look = await chatJson(
      cfg,
      [
        { role: "system", content: "Check ONE line of a student's working against the reference. Compare facts only: numbers, names, what happens. Wording, brevity and rounding do not matter. A count in a line, such as \"4 faults\", is the count so far. Use only the reference, not your memory." },
        { role: "user", content: `Problem: ${solution.problem}\nReference:\n${solution.steps.map((s) => `${s.title}: ${s.explain}${s.result ? ` = ${s.result}` : ""}`).join("\n")}\nAnswer: ${solution.answer}\n\nLines before it:\n${lines.slice(0, at).map((l) => l.line).join("\n") || "(none)"}\n\nThe line to check: ${lines[at].line}` },
      ],
      Look,
      { think: false, temperature: 0, maxTokens: 600 },
    );
    return look.right;
  } catch {
    return false;
  }
}

/** Small models sometimes blurt the right value anyway; hide it. */
export function redactAnswers(r: WorkCheck, solution: Solution): WorkCheck {
  const secrets = [solution.answer, ...solution.steps.map((s) => s.result ?? "")]
    .map((x) => x.trim())
    .filter((x) => x.length >= 2);
  // Parenthesised asides that restate a value: "(2 mA)", "(0.002 A)".
  const scrub = (t: string) => {
    let out = t;
    for (const v of secrets) out = out.split(v).join("[the correct value]");
    return out.replace(/\s*\([^)]*\[the correct value\][^)]*\)/g, "").replace(/(equals|is|=)\s*[-\d.]+(\s*[a-zA-ZΩµ]+)?\s*\[the correct value\]/g, "$1 something else");
  };
  return { ...r, hint: scrub(r.hint), lines: r.lines.map((l) => ({ ...l, issue: scrub(l.issue) })) };
}
