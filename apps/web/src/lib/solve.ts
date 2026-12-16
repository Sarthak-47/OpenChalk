import { z } from "zod";
import { chatJson, type ProviderConfig } from "./llm/providers";
import { checkAgainst, checkAnswer, checkStep, type CheckResult } from "./math/verify";
import { symbolicEqual } from "./math/engine";

/**
 * Solve: step-by-step numericals, engineering style
 * (givens → formula → substitution → units → answer), with every number
 * recomputed by OpenChalk before the student sees it.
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
        explain: z.string().describe("Markdown + LaTeX explanation of the step"),
        compute: z.string().optional().describe("If this step computes a number: a plain calculator expression WITH units, e.g. '12 V / (4 kohm)'"),
        result: z.string().optional().describe("The value this step gets, with unit, e.g. '3 mA'"),
      }),
    )
    .min(1),
  answer: z.string().describe("Final answer with unit, or a symbolic expression"),
  answerCompute: z.string().optional().describe("Calculator expression with units that gives the final answer"),
});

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
  /** True when every computed step was re-checked and matched. */
  verified: boolean;
}

const SYSTEM = `You solve engineering problems step by step like a good textbook: list givens with units, state what to find, name the governing law, then steps: formula → substitution → result with units. For every step that produces a number, give "compute" as a plain calculator expression with units (use *, /, ^, sqrt(), sin(), units like V, A, ohm, kohm, N, kN, m, mm, s, kg, Pa, MPa, J, W, deg) and "result" with its unit. Use LaTeX in explanations.`;

function verifySteps(raw: z.infer<typeof SolveOut>): Solution {
  const steps: SolveStep[] = raw.steps.map((s) => ({
    ...s,
    check: s.compute && s.result ? checkStep(s.compute, s.result) : null,
  }));
  const answerCheck = raw.answerCompute ? checkStep(raw.answerCompute, raw.answer) : null;
  const checks = [...steps.map((s) => s.check), answerCheck].filter((c): c is CheckResult => c !== null);
  return {
    problem: raw.problem,
    givens: raw.givens,
    find: raw.find,
    concept: raw.concept,
    steps,
    answer: raw.answer,
    answerCheck,
    verified: checks.length > 0 && checks.every((c) => c.ok),
  };
}

export async function solveProblem(cfg: ProviderConfig, problem: string, context = ""): Promise<Solution> {
  const messages = [
    { role: "system" as const, content: SYSTEM + (context ? `\n\nRelevant passages from the student's material:\n${context}` : "") },
    { role: "user" as const, content: problem },
  ];
  // Fast first pass: the calculator checks every step, so thinking is only
  // spent on the repair round, when it finds a problem.
  const first = await chatJson(cfg, messages, SolveOut, { think: false });
  let solution = verifySteps(first);
  const failures = [...solution.steps.map((s, i) => (s.check && !s.check.ok ? `Step ${i + 1} (${s.title}): ${s.check.reason}` : null)), solution.answerCheck && !solution.answerCheck.ok ? `Final answer: ${solution.answerCheck.reason}` : null].filter(Boolean);
  if (failures.length) {
    // One repair round: show the model what the calculator found.
    const fixed = await chatJson(
      cfg,
      [
        ...messages,
        { role: "assistant", content: JSON.stringify(first) },
        { role: "user", content: `A calculator re-checked your steps and found problems:\n${failures.join("\n")}\nFix the solution. Reply with the full corrected JSON.` },
      ],
      SolveOut,
      { think: true },
    );
    solution = verifySteps(fixed);
  }
  return solution;
}

/** Check a student's final answer: numbers with units, or algebra via SymPy. */
export async function checkFinalAnswer(solution: Solution, given: string): Promise<{ ok: boolean; reason?: string }> {
  // Compare with the calculator's value when there is one, not the model's wording.
  const verified = solution.answerCheck?.ok ? solution.answerCheck.computed : undefined;
  const numeric = verified ? checkAgainst(verified, given) : checkAnswer(solution.answer, given);
  if (numeric.ok) return { ok: true };
  if (numeric.reason?.startsWith("Could not")) {
    const sym = await symbolicEqual(solution.answer, given);
    if (sym !== null) return sym ? { ok: true } : { ok: false, reason: "That expression is not equivalent to the answer." };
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
          "Compare the student's working with the verified solution line by line. Find the FIRST line where their working goes wrong (wrong formula, algebra slip, unit error, arithmetic). Judge their method on its own merits; a different valid method is fine. In the issue and hint fields, say WHAT kind of mistake it is and where, but never state the correct value, result or answer: the student must fix it themselves.",
      },
      {
        role: "user",
        content: `Problem: ${solution.problem}\nVerified answer: ${solution.answer}\nVerified steps:\n${solution.steps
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
