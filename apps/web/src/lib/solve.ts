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
}

const SYSTEM = `You solve engineering, maths, statistics and machine learning problems step by step like a good textbook: list the givens, name the governing idea, then the steps. Use LaTeX between $ signs for all maths in explanations.

You do NOT do arithmetic. A calculator runs your "compute" and shows the result to the student, so never write a computed number yourself: write the formula and what goes into it, and stop before the equals sign of the result.

"compute" is one of two kinds. Name each result, and use the names in later steps:
1. With units: "I = 12 V / (2 kohm + 4 kohm)", then "P = I^2 * 4 kohm" (V, A, ohm, kohm, N, kN, m, mm, s, kg, Pa, MPa, J, W, deg). Units inside every number.
2. Without units, the maths language. Several lines are separated by ";", e.g. "A = [[4,1],[2,3]]; lam = eigenvals(A)".
   + - * / ^ and @ for matrix product, exp log (natural) log2 sqrt sin cos tan tanh sigmoid relu softmax abs sum prod mean median var std (population) svar sstd (sample) cov corr max min argmax; x[0] is the first item of a list
   matrices: det inv transpose trace rank rref eigenvals eigenvecs singvals solve_linear(A,b) lstsq(X,y) design(x) (adds the column of ones) dot norm cross outer hadamard conv(X,K)
   calculus: diff(f,x) diff(f,x,2) grad(f,[x,y]) hessian(f,[x,y]) jacobian subs(f,x,1,y,2) integrate(f,x) integrate(f,x,a,b) limit(f,x,a) solve(eq,x) (means eq = 0) taylor(f,x,0,4) series_sum(f,k,1,n); oo is infinity
   statistics: normal_pdf normal_cdf(x,mu,sd) normal_inv(p) binom_pmf(k,n,p) binom_cdf poisson_pmf(k,lam) factorial binomial entropy(p) (bits, takes counts too) kl(p,q) (nats) cross_entropy(p,q)
A sum over data may be written sum((x - mu)^2 for x in data).
Nothing else exists: no other Python, no "from ... to", no words. Write integrals as integrate(f,x,a,b) and derivatives as diff(f,x). A name must be defined ("name = ...") before it is used, the values from the problem too. "final.compute" uses names from the steps, never a number you worked out. "final.check" gets the same answer a second way, straight from the numbers in the problem, so that slips show up: use the built-in function when there is one.
Prefer built-in functions to working by hand: eigenvals(A) rather than expanding determinants, inv(A) rather than cofactors, unless the problem asks for that method.
Keep every explanation under 60 words and at most 7 steps.`;

/** Turn a program into single lines, so one bad line does not lose the rest. */
export function linesOf(code: string): string[] {
  const out: string[] = [];
  let open = "";
  for (const part of code.split(/;|\n/)) {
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

const CONSTANTS = /^(?:pi|e|E|oo|inf|infinity|ans|alpha|beta|gamma|delta|epsilon|eta|theta|lam|lambda|mu|nu|rho|sigma|tau|phi|omega)$/;

/**
 * Names used before any step defined them. SymPy takes those for unknowns and
 * answers "lam" to "lam", so they go back to the model. A single letter may
 * really be an unknown (x in a derivative) unless the problem gives its value.
 */
export function undefinedNames(line: string, defined: Set<string>, given: Set<string>): string[] {
  const used = line.replace(/^\s*[A-Za-z]\w*(?:\s*,\s*[A-Za-z]\w*)*\s*=(?!=)/, "").match(/(?<![\w.])[A-Za-z]\w*(?!\w|\s*\()/g) ?? [];
  // The x of "x^2 for x in data" belongs to the loop.
  const loop = new Set([...line.matchAll(/\bfor\s+([A-Za-z]\w*(?:\s*,\s*[A-Za-z]\w*)*)\s+in\b/g)].flatMap((m) => [...m[1].split(/\s*,\s*/), "for", "in"]));
  return [...new Set(used)].filter((n) => !loop.has(n)).filter((n) => !defined.has(n) && (given.has(n) || (n.length > 1 && !CONSTANTS.test(n))));
}

const GREEK = "alpha|beta|gamma|delta|epsilon|eta|theta|lambda|mu|nu|rho|sigma|tau|phi|omega";

/** A calculator name as maths: lam1, x_bar, A_inv, grad_w1. LaTeX is left alone. */
export function nice(name: string): string {
  const m = /^([A-Za-z]+?)(?:_?(\d+)|_(\w+))?$/.exec(name);
  if (!m) return name;
  const [, word, digits, sub] = m;
  const greek = word === "lam" ? "lambda" : word;
  const base = new RegExp(`^(?:${GREEK})$`, "i").test(greek) ? `\\${greek}` : word.length > 1 ? `\\text{${word}}` : word;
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
  const parts = code.replace(/^\s*[A-Za-z]\w*\s*=(?!=)/, "").trim().replace(/^\[([^[\]]*)\]$/, "$1").split(",").map((x) => x.trim());
  if (parts.length > 1 && parts.every((p) => /^[A-Za-z]\w*$/.test(p))) return parts.map(nice);
  const bare = names.map((n) => n.replace(/^\$|\$$/g, "").trim()).filter(Boolean);
  const plain = (n: string) => n.replace(/[\\{}\s]/g, "");
  if (bare.some((n, k) => defined.has(plain(n)) && parts[k] !== plain(n))) return [];
  return bare.map(nice);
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
  if (!/^[A-Za-z]\w*$/.test(name)) return null;
  const plain = /^[-+]?\d+(?:\.\d+)?(?:e-?\d+)?(?:\s*\/\s*\d+(?:\.\d+)?)?(?:\s*[A-Za-zµ]+(?:\^?\d)?(?:\/[A-Za-z]+(?:\^?\d)?)?)?$/.test(v);
  return plain || (/^\[[\s\d.,[\]eE+-]*\]$/.test(v) && v.length > 2) ? `${name} = ${v}` : null;
}

interface Verified {
  solution: Solution;
  problems: string[];
}

async function work(raw: Raw): Promise<Verified> {
  const problems: string[] = [];
  const parts = [...raw.steps.map((s) => ({ code: s.compute, unit: s.unit })), { code: raw.final.compute, unit: raw.final.unit }, { code: raw.final.check, unit: raw.final.unit }].map((p) => ({ lines: p.code ? linesOf(p.code) : [], unit: p.unit }));
  const named = new Set(parts.flatMap((p) => p.lines).flatMap((l) => /^\s*([A-Za-z]\w*)\s*=(?!=)/.exec(l)?.[1] ?? []));
  const extra = raw.givens.flatMap((g) => {
    const line = givenLine(g.symbol, g.value);
    const name = line?.split(" = ")[0] ?? "";
    // Left alone when a step names it, or when it is the unknown of a derivative.
    return line && !named.has(name) && !parts.some((p) => p.lines.some((l) => new RegExp(`\\b(?:diff|grad|solve|integrate|hessian)\\(.*,\\s*\\[?${name}\\b`).test(l))) ? [line] : [];
  });
  const all = [...extra, ...parts.flatMap((p) => p.lines)].slice(0, 40);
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
    return { title: s.title, explain: s.explain, compute: s.compute, result: v ? `$${v.latex}$` : undefined, check };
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
  // The second route has to arrive at the same place.
  const again = v ? run(parts.at(-1)!, "final.check", true) : null;
  const agree = !v || !again ? null : sameValue(v, again);
  if (agree === false) problems.push(`The two routes disagree: the steps give ${v!.text}, but final.check "${raw.final.check}" gives ${again!.text}. One of them is set up wrongly. Find out which and correct it.`);
  const names = answerNames(raw.final.names, code ?? "", defined);
  // Without a value at the end, the last thing the calculator found is worth more than a sentence.
  const fallback = code || parts.some((p) => p.lines.length) ? steps.findLast((s) => s.result)?.result : undefined;
  let answer = fallback ?? raw.final.words ?? "";
  if (v) {
    answer =
      v.numbers.length > 1 && names.length === v.numbers.length
        ? `$${names.map((n, i) => `${n} = ${Number(v.numbers[i].toPrecision(5))}`).join(",\\; ")}$`
        : `$${names.length === 1 ? `${names[0]} = ` : ""}${v.latex}$`;
  }
  return {
    problems,
    solution: {
      problem: raw.problem,
      givens: raw.givens,
      find: raw.find,
      concept: raw.concept,
      steps,
      answer: answer.trim() || steps.at(-1)?.result || steps.at(-1)?.explain || "",
      answerCheck: honest ? { ok: true, computed: v.quantity } : null,
      answerValues: honest && v.numbers.length > 1 ? v.numbers : undefined,
      answerExpr: honest && v.numbers.length === 0 ? v.text : undefined,
      verified: honest && steps.every((s) => s.check === null || s.check.ok) && problems.length === 0,
    },
  };
}

export async function solveProblem(cfg: ProviderConfig, problem: string, context = "", signal?: AbortSignal): Promise<Solution> {
  const messages = [
    { role: "system" as const, content: SYSTEM + (context ? `\n\nPassages from the student's material, for notation only when relevant:\n${context}` : "") },
    { role: "user" as const, content: problem },
  ];
  let raw = await chatJson(cfg, messages, SolveOut, { think: false, signal });
  let best = await work(raw);
  // Tell the model what the calculator could not use, twice at most.
  for (let round = 0; round < 2 && best.problems.length; round++) {
    const fixed = await chatJson(
      cfg,
      [
        ...messages,
        { role: "assistant", content: JSON.stringify(raw) },
        { role: "user", content: `Problems found when running your steps:\n${best.problems.slice(0, 8).join("\n")}\nCorrect them. Reply with the full corrected JSON.` },
      ],
      SolveOut,
      { think: false, signal },
    ).catch((e: Error) => {
      if (signal?.aborted) throw e;
      return null; // keep what there is, marked as not checked
    });
    if (!fixed) break;
    const next = await work(fixed);
    if (next.problems.length > best.problems.length || (best.solution.answerCheck && !next.solution.answerCheck)) break;
    raw = fixed;
    best = next;
  }
  return best.solution;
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
