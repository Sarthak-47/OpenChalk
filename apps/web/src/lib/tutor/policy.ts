/**
 * Attempt-first help ladder.
 *
 * Evidence (Bastani et al., PNAS 2025): an AI that hands out answers leaves
 * students worse off once it is removed; a tutor that makes them try first
 * does not. So help escalates one rung at a time, and the full solution is
 * reached only after real attempts or an explicit request.
 */

export const HELP_LEVELS = ["question", "hint", "partial_step", "solution"] as const;
export type HelpLevel = (typeof HELP_LEVELS)[number];

export interface ProblemState {
  /** Number of genuine attempts the student has submitted. */
  attempts: number;
  /** Highest help level already given. */
  given: HelpLevel | null;
}

export type StudentAction =
  | { kind: "attempt"; correct: boolean }
  | { kind: "ask_for_help" }
  | { kind: "show_me" };

/** Attempts needed before the tutor will give the full solution unprompted. */
export const ATTEMPTS_BEFORE_SOLUTION = 2;

function rank(level: HelpLevel | null): number {
  return level === null ? -1 : HELP_LEVELS.indexOf(level);
}

/**
 * Decide the next help level. Returns null when the student got it right
 * and no help is needed.
 */
export function nextHelp(state: ProblemState, action: StudentAction): HelpLevel | null {
  if (action.kind === "attempt" && action.correct) return null;

  const attempts = state.attempts + (action.kind === "attempt" ? 1 : 0);
  const current = rank(state.given);

  // "Show me" jumps to the solution only once the student has tried at least once.
  if (action.kind === "show_me" && attempts >= 1) return "solution";

  const next = Math.min(current + 1, HELP_LEVELS.length - 1);
  const candidate = HELP_LEVELS[next];

  // Never reveal the full solution before enough attempts.
  if (candidate === "solution" && attempts < ATTEMPTS_BEFORE_SOLUTION) {
    return "partial_step";
  }
  return candidate;
}
