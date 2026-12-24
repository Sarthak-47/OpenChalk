import { z } from "zod";
import { chatJson, type ProviderConfig } from "./llm/providers";
import { compute, symbolicEqual, type Computed } from "./math/engine";
import { checkAgainst, checkAnswer, checkEquation, latexToPlain, numbersIn, UnitCalculator, type CheckResult, type Quantity } from "./math/verify";

/**
 * Solve: step-by-step working, engineering style (givens, formula,
 * substitution, answer). The model decides the method and writes the
 * calculator input; it never writes a result. Every number comes from the
 * calculator (SymPy for matrices, calculus and statistics), because small
 * models pick the right method far more often than they get the sums right.
 */

const SolveOut = z.object({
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
    unit: z.string().optional(),
    check: z.string().optional().describe("The same answer again in ONE line by a different or more direct route, using only numbers from the problem, e.g. 'inv([[2,1],[1,3]])' or '12 V / (6 kohm)'"),
    words: z.string().optional().describe("Only when the answer is not a value or formula: the answer in one sentence"),
  }),
});
type Raw = z.infer<typeof SolveOut>;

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
  /** A formula answer as plain text, for comparing with SymPy. */
  answerExpr?: string;
  /** True when the answer and every computed step came from the calculator. */
  verified: boolean;
  /** Why not, in the calculator's words. For finding out what went wrong. */
  issues?: string[];
}

const LANGUAGE_AT = '"compute" is one of two kinds.';
const SYSTEM = `You solve engineering, maths, statistics and machine learning problems step by step like a good textbook: list the givens, name the governing idea, then the steps. Use LaTeX between $ signs for all maths in explanations.

You do NOT do arithmetic. A calculator runs your "compute" and shows the result to the student, so never write a computed number yourself: write the formula and what goes into it, and stop before the equals sign of the result.

"compute" is one of two kinds. Name each result, and use the names in later steps:
1. With units: "I = 12 V / (2 kohm + 4 kohm)", then "P = I^2 * 4 kohm" (V, A, ohm, kohm, N, kN, m, mm, s, kg, Pa, MPa, J, W, deg). Units inside every number.
2. Without units, the maths language. Several lines are separated by ";", e.g. "A = [[4,1],[2,3]]; lam = eigenvals(A)".
   + - * / ^ and @ for matrix product, exp log (natural) log2 sqrt sin cos tan tanh sigmoid relu softmax abs sum prod mean median var std (divide by n: whole population, MLE) svar sstd (divide by n-1: estimates from a sample, t tests) tstat(data, mu) cov corr max min argmax; x[0] is the first item of a list
   matrices: det inv transpose trace rank rref eigenvals eigenvecs singvals solve_linear(A,b) lstsq(X,y) design(x) (adds the column of ones) dot norm cross outer hadamard conv(X,K) stationary(P) (Markov chain, rows are the current state)
   calculus: diff(f,x) diff(f,x,2) grad(f,[x,y]) hessian(f,[x,y]) jacobian subs(f,x,1,y,2) integrate(f,x) integrate(f,x,a,b) limit(f,x,a) solve(eq,x) (means eq = 0), several equations at once as "x, y = solve([x + y - 3, x - y - 1], [x, y])", taylor(f,x,0,2) (up to x^2) series_sum(f,k,1,n); oo is infinity
   statistics: normal_pdf normal_cdf(x,mu,sd) normal_inv(p) binom_pmf(k,n,p) binom_cdf poisson_pmf(k,lam) factorial binomial entropy(p) (bits, takes counts too) kl(p,q) (nats) kl_normal(mu1,sd1,mu2,sd2) (between normals, takes standard deviations) cross_entropy(p,q)
A function may be defined and called: "f(x) = x^3 - 2; df = diff(f, x); x1 = x0 - f(x0)/df(x0)". Lists are indexed from 0 with range(n): "sum(a[i]*b[i] for i in range(4))". corr(x, y) is the correlation. A sum over data may be written sum((x - mu)^2 for x in data).
Nothing else exists: no other Python, no "from ... to", no words. Write integrals as integrate(f,x,a,b) and derivatives as diff(f,x). A name must be defined ("name = ...") before it is used, the values from the problem too. "final.compute" uses names from the steps, never a number you worked out. It holds everything the question asks for: two eigenvalues and a ratio are "[lam[0], lam[1], ratio]". "final.check" gets the same answer a second way, straight from the numbers in the problem, so that slips show up: use the built-in function when there is one.
Prefer built-in functions to working by hand: eigenvals(A) rather than expanding determinants, inv(A) rather than cofactors, unless the problem asks for that method.
Keep every explanation under 60 words and at most 7 steps.`;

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
export const isLiteral = (code: string) => /^(?:[A-Za-z]\w*\s*=(?!=))?[\s\d.,()[\]eE+-]*$/.test(code) && !/\d\s*[-+]\s*\d/.test(code);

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
  const loop = new Set([...line.matchAll(/\bfor\s+([A-Za-z]\w*(?:\s*,\s*[A-Za-z]\w*)*)\s+in\b/g)].flatMap((m) => [...m[1].split(/\s*,\s*/), "for", "in"]));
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

interface Value {
  latex: string;
  numbers: number[];
  text: string;
  quantity?: Quantity;
}

/** The same numbers, in any order for a few roots, in order for a matrix. */
function sameValue(a: Value, b: Value): boolean | null {
  if (a.numbers.length === 0 || b.numbers.length === 0) return null;
  if (a.quantity && b.quantity && a.quantity.unit !== b.quantity.unit) return null;
  if (a.numbers.length !== b.numbers.length) return b.numbers.length === 1 || a.numbers.length === 1 ? null : false;
  const close = (x: number, y: number) => Math.abs(x - y) <= Math.max(0.01 * Math.abs(y), 1e-9);
  return a.numbers.every((x, i) => close(x, b.numbers[i])) || (a.numbers.length <= 4 && a.numbers.every((x) => b.numbers.some((y) => close(x, y))));
}

/** "w_0", "0" as "w_0 = 0": values of the problem, for steps that forget to name them. */
export function givenLine(symbol: string, value: string): string | null {
  const name = symbol.replace(/[$\\{}\s]/g, "").replace(/^lambda/, "lam");
  const v = value.replace(/\$/g, "").replace(/\\(?:,|;|text|mathrm)/g, "").replace(/Ω/g, "ohm").trim();
  // f(x) = ln(1+x), in the calculator's own notation.
  if (/^[A-Za-z]\w*\([A-Za-z]\w*(?:,[A-Za-z]\w*)*\)$/.test(name)) return /^[\w\s+*/^().-]+$/.test(v) && !/[A-Za-z]{2,} [A-Za-z]/.test(v) ? `${name} = ${v}` : null;
  if (!/^[A-Za-z]\w*$/.test(name)) return null;
  // The vector (1, 2, 3).
  if (/^\(\s*-?[\d.]+(?:\s*,\s*-?[\d.]+)+\s*\)$/.test(v)) return `${name} = [${v.slice(1, -1).trim()}]`;
  const plain = /^[-+]?\d+(?:\.\d+)?(?:e-?\d+)?(?:\s*\/\s*\d+(?:\.\d+)?)?(?:\s*[A-Za-zµ]+(?:\^?\d)?(?:\/[A-Za-z]+(?:\^?\d)?)?)?$/.test(v);
  return plain || (/^\[[\s\d.,[\]eE+-]*\]$/.test(v) && v.length > 2) ? `${name} = ${v}` : null;
}

/** Letters in a result that the problem never mentions: "f + x" for an f that nothing defines. */
export function strayNames(text: string, problem: string): string[] {
  const flat = (s: string) => s.replace(/_/g, "").replace(/lambda/g, "lam").toLowerCase();
  const known = new Set(flat(problem).match(/[a-z]\w*/g) ?? []);
  const used = text.match(/(?<![\w.])[A-Za-z]\w*(?!\w|\s*\()/g) ?? [];
  return [...new Set(used)].filter((n) => !/^(?:e|E|I|C|pi|oo|exp|True|False|Matrix)$/.test(n) && !known.has(flat(n)));
}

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
  return !/\bbetween\b/i.test(ask) && (/\b(?:and|as well as)\s+(?:the|its|their|also)\b/i.test(ask) || /^\s*\$?[A-Za-z](?:_?\d)?\$?(?:\s*,\s*\$?[A-Za-z](?:_?\d)?\$?)*,?\s+and\s+\$?[A-Za-z](?:_?\d)?\$?(?!\w)/.test(ask));
}

const ROUTES = "The two routes disagree:";
/** "final_val = 2" says nothing to a student. */
const WORKING_NAME = /^(?:\\text\{)?(?:final|result|ans(?:wer)?|output|res|val(?:ue)?)\b/i;

interface Verified {
  solution: Solution;
  problems: string[];
}

async function work(raw: Raw, asked: string): Promise<Verified> {
  const problems: string[] = [];
  const parts = [...raw.steps.map((s) => ({ code: s.compute, unit: s.unit })), { code: raw.final.compute, unit: raw.final.unit }, { code: raw.final.check, unit: raw.final.unit }].map((p) => ({ lines: p.code ? linesOf(p.code) : [], unit: p.unit }));
  const named = new Set(parts.flatMap((p) => p.lines).flatMap((l) => /^\s*([A-Za-z]\w*)\s*=(?!=)/.exec(l)?.[1] ?? []));
  // Functions last: they may use the other values.
  const givens = [...raw.givens].sort((a, b) => Number(a.symbol.includes("(")) - Number(b.symbol.includes("(")));
  const extra = givens.flatMap((g) => {
    const line = givenLine(g.symbol, g.value);
    const [left = "", val = ""] = line?.split(" = ") ?? [];
    const name = left.replace(/\(.*/, "");
    // Left alone when a step names it, or when it is the unknown of a derivative there (a one-line check keeps its own unknowns).
    return line && !named.has(name) && !parts.slice(0, -1).some((p) => p.lines.some((l) => new RegExp(`\\b(?:diff|grad|solve|integrate|hessian)\\(.*,\\s*\\[?${name}\\b`).test(l))) ? [line, ...(name.includes("_") ? [`${name.replace(/_/g, "")} = ${val}`] : [])] : [];
  });
  const all = [...extra, ...parts.flatMap((p) => p.lines)].slice(0, 40); // the engine takes no more: MAX_STEPS in compute.py
  const exact = all.length ? await compute(all) : null;
  // "12 V": this problem has units, which SymPy does not follow.
  const hasUnits = all.some((l) => /\d\s*(?:[kmMuµGn]?(?:V|A|W|N|J|Hz|F|H|Pa|C)|k?ohm|mm|cm|km|kg|deg|rad|m|s|K)\b/.test(l));
  const calc = new UnitCalculator();
  // x in diff(f, x) or solve(eq, x) is an unknown on purpose.
  const defined = new Set(all.flatMap((l) => [...l.matchAll(/,\s*\[?\s*([A-Za-z]\w*(?:\s*,\s*[A-Za-z]\w*)*)\s*\]?\s*(?=[,)])/g)].filter(() => /\b(?:solve|diff|grad|hessian|jacobian|integrate|limit|subs|taylor|series_sum)\(/.test(l)).flatMap((m) => m[1].split(/\s*,\s*/))));
  const given = new Set(raw.givens.filter((g) => /^[-+\d.[]/.test(g.value.trim())).map((g) => g.symbol.replace(/[$\\{}_]/g, "")));
  let at = 0;
  const run = (p: { lines: string[]; unit?: string }, where: string, quiet = false): Value | null => {
    const problem = (text: string) => !quiet && problems.push(text);
    let value: Value | null = null;
    for (const line of p.lines) {
      const sym: Computed | null = exact?.[at++] ?? null;
      const u = calc.run(line, p.unit);
      value = null;
      const typed = quiet ? [] : typedNumbers(line, asked);
      if (typed.length) problem(`${where}: "${line}" contains ${typed.slice(0, 4).join(", ")}, which the problem does not give. Do not work numbers out yourself: write the calculation, e.g. "b = transpose(X) @ y".`);
      const missing = hasUnits && u ? [] : undefinedNames(line, defined, given);
      if (missing.length) {
        problem(`${where}: "${line}" uses ${missing.join(", ")}, which no earlier step defines. Write "${missing[0]} = ..." in the step that works it out or takes it from the problem.`);
        continue;
      }
      if (u && (hasUnits || !sym?.ok)) value = { latex: `\\text{${u.text}}`, text: u.text, numbers: [u.quantity.value], quantity: u.quantity };
      else if (sym?.ok) value = { latex: sym.latex, text: sym.text, numbers: sym.numbers, quantity: sym.numbers.length === 1 ? { value: sym.numbers[0], unit: "" } : undefined };
      else problem(`${where}: the calculator could not run "${line}"${sym && !sym.ok ? `: ${sym.error}` : ""}.`);
      // A name whose line failed stays undefined, or it would pass for an unknown.
      if (value) for (const n of /^\s*([A-Za-z]\w*(?:\s*,\s*[A-Za-z]\w*)*)\s*=(?!=)/.exec(line)?.[1].split(",") ?? []) defined.add(n.trim());
    }
    return value;
  };

  run({ lines: extra }, "Given", true);
  const steps: SolveStep[] = raw.steps.map((s, i) => {
    const where = `Step ${i + 1} (${s.title})`;
    const v = run(parts[i], where);
    let check: CheckResult | null = v ? { ok: true, computed: v.quantity } : null;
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
  const circular = ran !== null && ran.text === code?.trim();
  if (circular)
    problems.push(`Final answer: "${code}" is not defined in any step. Write "${code} = ..." in the step that works it out.`);
  const v = circular ? null : ran;
  const honest = v !== null && !(code && isLiteral(code));
  if (v && !honest) problems.push(`Final answer: "${code}" is a number you wrote yourself. Use the names defined in the steps.`);
  if (!code && (!raw.final.words || /\d/.test(raw.final.words))) problems.push('Final answer: "final.compute" is missing.');
  // The unknowns of solve() are what was asked for, so they cannot be part of the answer.
  const unknowns = new Set(all.flatMap((l) => [...l.matchAll(/\bsolve\(.*,\s*\[?\s*([A-Za-z]\w*(?:\s*,\s*[A-Za-z]\w*)*)\s*\]?\s*\)/g)].flatMap((m) => m[1].split(/\s*,\s*/))));
  const open = v && !v.quantity?.unit ? [...unknowns].filter((n) => new RegExp(`(?<!\\w)${n}(?!\\w)`).test(v.text)) : [];
  if (open.length) problems.push(`Final answer: it still contains ${open.join(", ")} instead of a value. Keep what solve finds under those names: "${[...unknowns].join(", ")} = solve([...], [${[...unknowns].join(", ")}])".`);
  // "v" is still in the answer although the problem says v = 0.5.
  const left = v ? raw.givens.map((g) => givenLine(g.symbol, g.value)?.split(" = ") ?? []).filter(([n]) => n && new RegExp(`(?<!\\w)${n}(?!\\w)`).test(v.text) && !v.quantity?.unit) : [];
  if (left.length) problems.push(`Final answer: it still contains ${left.map(([n]) => n).join(", ")}. Put in the value from the problem, e.g. subs(${code}, ${left[0][0]}, ${left[0][1]}).`);
  const stray = v && !v.quantity && /\d/.test(asked) ? strayNames(v.text, asked) : [];
  if (stray.length) problems.push(`Final answer: it contains ${stray.join(", ")}, which neither the problem nor a step defines. Write "${stray[0]} = ..." first.`);
  const fixed = v && !v.quantity?.unit ? fixedNames(asked).filter((n) => new RegExp(`(?<!\\w)${n}(?!\\w)`).test(v.text)) : [];
  if (fixed.length && !left.length) problems.push(`Final answer: it still contains ${fixed.join(", ")}, but the problem gives their values. Use subs(...) with those values.`);
  if (v && v.numbers.length === 1 && wantsSeveral(asked)) problems.push('Final answer: the question asks for more than one value. Put all of them in final.compute, e.g. "[w_opt, J_min]".');
  // The second route has to arrive at the same place.
  const again = v ? run(parts.at(-1)!, "final.check", true) : null;
  const agree = !v || !again ? null : sameValue(v, again);
  if (agree === false) problems.push(`${ROUTES} the steps give "${code}" = ${v!.text}, but final.check "${raw.final.check}" gives ${again!.text}. One of them is set up wrongly. Find out which and correct it.`);
  const names = askedNames(asked, answerNames(raw.final.names, code ?? "", defined));
  // Without a value at the end, the last thing the calculator found is worth more than a sentence.
  const fallback = code || parts.some((p) => p.lines.length) ? steps.findLast((s) => s.result)?.result : undefined;
  let answer = fallback ?? raw.final.words ?? "";
  if (v) {
    answer =
      v.numbers.length > 1 && names.length === v.numbers.length
        ? `$${names.map((n, i) => `${n} = ${Number(v.numbers[i].toPrecision(5))}`).join(",\\; ")}$`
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
      answerExpr: honest && v.numbers.length === 0 ? v.text : undefined,
      verified: honest && steps.every((s) => s.check === null || s.check.ok) && problems.length === 0,
      ...(problems.length > 0 && { issues: problems }),
    },
  };
}

const Route = z.object({
  compute: z.string().describe("The whole calculation, lines separated by ';', ending with the line that gives everything the question asks for"),
});

/** Every value of the shorter list is in the longer one. */
export function agrees(a: number[], b: number[]): boolean {
  const [few, many] = a.length <= b.length ? [a, b] : [b, a];
  return few.length > 0 && few.every((x) => many.some((y) => Math.abs(x - y) <= Math.max(0.01 * Math.abs(y), 1e-6)));
}

/** The problem worked out again from nothing, without seeing the first solution. */
async function anotherRoute(cfg: ProviderConfig, problem: string, temperature: number, signal?: AbortSignal): Promise<{ code: string; numbers: number[] } | null> {
  try {
    const { compute: code } = await chatJson(
      cfg,
      [
        { role: "system", content: `You turn problems into input for a calculator. First be clear which formula applies and what every number means.\n${SYSTEM.slice(SYSTEM.indexOf(LANGUAGE_AT))}\nReply only with "compute".` },
        { role: "user", content: problem },
      ],
      Route,
      { think: false, temperature, signal, maxTokens: SHORT },
    );
    const lines = linesOf(code);
    if (lines.some((l) => typedNumbers(l, problem).length)) return null;
    const out = (await compute(lines))?.at(-1);
    return out?.ok && out.numbers.length ? { code, numbers: out.numbers } : null;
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
async function crossCheck(cfg: ProviderConfig, problem: string, best: Verified, redo: (note: string) => Promise<Verified | null>, follow: (code: string) => Promise<Verified>, signal?: AbortSignal, onStage: (text: string) => void = () => {}): Promise<Verified> {
  const values = (v: Verified) => v.solution.answerValues ?? (v.solution.answerCheck?.computed && !v.solution.answerCheck.computed.unit ? [v.solution.answerCheck.computed.value] : []);
  const mine = values(best);
  const broken = (v: Verified) => v.problems.filter((p) => !p.startsWith(ROUTES));
  /** The whole solution once more, for what a correction of single lines did not cure. */
  const rewritten = async (right?: number[]): Promise<Verified> => {
    if (!broken(best).length) return best;
    onStage("Writing the steps again, without the mistake…");
    const next = await redo(best.problems.slice(0, 8).join("\n"));
    if (!next || (best.solution.answerCheck && !next.solution.answerCheck)) return best;
    if (right && !(agrees(values(next), right) && values(next).length >= right.length)) return best;
    return next.problems.length < best.problems.length ? next : best;
  };
  // Formulas and values with units have their own checks.
  if (mine.length === 0 && (best.solution.answerCheck || best.problems.length === 0)) return rewritten();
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
  const votes: { code: string; numbers: number[] }[] = [];
  let careful: (typeof votes)[number] | undefined;
  for (const temperature of [0.2, 0.7, 0.9]) {
    onStage(votes.length ? "The two ways disagree. Working it out once more…" : "Working it out a second way, to be sure…");
    const vote = await anotherRoute(cfg, problem, temperature, signal);
    if (!vote) continue;
    // One value of the two that were asked for is not the whole answer.
    if (mine.length >= vote.numbers.length && agrees(mine, vote.numbers)) return settled(await rewritten(vote.numbers));
    careful = votes.find((v) => agrees(v.numbers, vote.numbers));
    if (careful) break;
    votes.push(vote);
  }
  if (!careful && votes.length && !mine.length) {
    // One calculation that ran is worth more than steps without a result.
    const shown = await follow(votes[0].code);
    const issue = "Only one calculation gave a result, so nothing confirms it.";
    return { problems: [issue], solution: { ...shown.solution, verified: false, issues: [...shown.problems, issue] } };
  }
  // The check inside the solution often repeats its own mistake, so it does not count as a second calculation.
  if (!careful && !votes.length) return best.problems.length ? rewritten() : unsure("A second, separate calculation did not succeed, so nothing confirms this one.");
  if (!careful) return unsure(`Working it out again gave something else: ${votes.map((v) => v.numbers.slice(0, 6).join(", ")).join("; ")}.`);
  onStage("Writing the steps again, without the mistake…");
  const next = await redo(`Working the problem out independently gives ${careful.numbers.slice(0, 9).map((n) => Number(n.toPrecision(6))).join(", ")}, with this calculation:\n${careful.code}\n${mine.length ? `Your steps give ${mine.slice(0, 9).join(", ")}.` : "Your steps give no value."} Two separate attempts got this, so your steps are probably wrong. Write the steps so that they follow this calculation, and explain each one.${broken(best).length ? `\n${broken(best).slice(0, 4).join("\n")}` : ""}`);
  const whole = next && (values(next).length >= careful.numbers.length || !wantsSeveral(problem));
  if (next && whole && agrees(values(next), careful.numbers) && next.problems.every((p) => p.startsWith(ROUTES))) return settled(next);
  // Two calculations made separately agree: show theirs rather than steps that lead elsewhere.
  const plain = await follow(careful.code);
  if (plain.problems.length === 0) return plain;
  return unsure(`Two independent calculations give ${careful.numbers.slice(0, 9).join(", ")} instead, from "${careful.code}".`);
}

export async function solveProblem(cfg: ProviderConfig, problem: string, context = "", signal?: AbortSignal, onStage: (text: string) => void = () => {}): Promise<Solution> {
  onStage("Writing the steps, then running each one through the calculator…");
  const messages = [
    { role: "system" as const, content: SYSTEM + (context ? `\n\nPassages from the student's material, for notation only when relevant:\n${context}` : "") },
    { role: "user" as const, content: problem },
  ];
  let raw = await chatJson(cfg, messages, SolveOut, { think: false, signal });
  let best = await work(raw, problem);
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
    const lines = linesOf(code);
    const last = lines.pop() ?? "";
    const name = /^\s*([A-Za-z]\w*)\s*=(?!=)/.exec(last)?.[1];
    const steps = (name || lines.length === 0 ? [...lines, last] : lines).map((l, i) => ({ title: `Line ${i + 1} of the calculation`, explain: i === 0 ? raw.concept : "", compute: l }));
    return work({ ...raw, steps, final: { names: [], compute: name ?? last } }, problem);
  };
  return (await crossCheck(cfg, problem, best, async (note) => (await redo(note))?.result ?? null, follow, signal, onStage)).solution;
}

/** Check a student's final answer: numbers with units, lists and matrices, or algebra via SymPy. */
export async function checkFinalAnswer(solution: Solution, given: string): Promise<{ ok: boolean; reason?: string }> {
  const values = solution.answerValues;
  if (values && values.length > 1) {
    const mine = numbersIn(given);
    if (mine.length < values.length) return { ok: false, reason: `The answer has ${values.length} values and I can read ${mine.length} in yours.` };
    const inOrder = values.every((v, i) => near(mine[i], v));
    const anyOrder = mine.length === values.length && values.every((v) => mine.some((x) => near(x, v))) && mine.every((x) => values.some((v) => near(x, v)));
    // The order matters in a matrix, not for two roots.
    if (inOrder || (anyOrder && values.length <= 3)) return { ok: true };
    const right = values.filter((v, i) => near(mine[i], v)).length;
    return { ok: false, reason: `${right} of the ${values.length} values are right.` };
  }
  // Compare with the calculator's value when there is one, not the model's wording.
  const verified = solution.answerCheck?.ok ? solution.answerCheck.computed : undefined;
  const numeric: CheckResult = solution.answerExpr ? { ok: false, reason: "Could not compare as a number" } : verified ? checkAgainst(verified, given) : checkAnswer(solution.answer, given);
  if (numeric.ok) return { ok: true };
  if (numeric.reason?.startsWith("Could not")) {
    const side = (t: string) => latexToPlain(t).replace(/^[^=]*=\s*/, "");
    const sym = await symbolicEqual(solution.answerExpr ?? side(solution.answer), side(given));
    if (sym !== null) return sym ? { ok: true } : { ok: false, reason: "That expression is not equivalent to the answer." };
    return { ok: false, reason: "I could not check that automatically. Compare it with the answer in the last step." };
  }
  return { ok: false, reason: numeric.reason };
}

/* ---------- check handwritten or typed working ---------- */

const WorkOut = z.object({
  lines: z.array(
    z.object({
      line: z.string().describe("The student's line of working, as written"),
      ok: z.boolean(),
      issue: z.string().describe("If wrong: what exactly is wrong (do not give the fix). Empty if ok"),
    }),
  ),
  firstError: z.number().int().describe("Index of the first wrong line, or -1 if all correct"),
  hint: z.string().describe("One hint to fix the first error, without giving the answer"),
});
export type WorkCheck = z.infer<typeof WorkOut>;

export async function checkWorking(cfg: ProviderConfig, solution: Solution, working: string): Promise<WorkCheck> {
  return chatJson(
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
          .join("\n")}\n\nStudent's working (one line per line):\n${working}`,
      },
    ],
    WorkOut,
    // Comparing lines with a verified solution needs no long reasoning; with
    // thinking on, local models were 10-30x slower and sometimes timed out.
    { think: false },
  ).then((r) => redactAnswers(r, solution));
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
