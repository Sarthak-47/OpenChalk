import { z } from "zod";
import { chatJson, type ProviderConfig } from "../llm/providers";
import { evaluateQuantity } from "../math/units";
import { checkAgainst, checkAnswer, closeEnough, numbersIn, readQuantity } from "../math/verify";
import { readPlainly, type TutorState, type Verdict } from "./policy";

/**
 * Was the student right? The tutor used to decide this while already talking,
 * and small models then praise wrong answers. So it is settled first: with
 * the calculator when the answer is a number, otherwise with one short
 * question to the model.
 */

const Judged = z.object({
  working: z.string().describe("Work the question out yourself in under 40 words, then compare"),
  verdict: z.enum(["right", "partly", "wrong", "confused", "question", "go_on", "off_topic"]),
  note: z.string().describe("If partly or wrong: the slip in the student's answer, in under 20 words. Otherwise empty"),
});

const Sums = z.object({
  asked: z.string().describe("Calculator input, with units, that gives the true answer to the tutor's question from the values of the problem"),
  gives: z.string().describe("Which quantity the student's number is, going by its unit and words, such as: the current. Empty if it is just the one asked for"),
  sum: z.string().describe("Calculator input, with units, that gives the true value of THAT quantity from the values of the problem. Never use the student's number. Empty if it is the one asked for"),
});

/**
 * Small models call a right value wrong when it answers the next question, or
 * when they slip in the sum themselves. So the model only says what the number
 * is and how to work it out; the calculator decides.
 */
export function settle(sums: { asked: string; gives: string; sum: string }, message: string, expected?: string): Reading | null {
  const mine = numbersIn(message);
  const unitOf = (calc: string | undefined) => {
    try {
      return readQuantity(calc ?? "").unit;
    } catch {
      return undefined;
    }
  };
  /** The unit of the sum's value when the student's number is that value. */
  const matches = (calc: string): string | null => {
    // A sum that is only a number was not worked out from anything.
    if (!/\d[^+*/^]*[-+*/^]/.test(calc.replace(/e-?\d+/gi, ""))) return null;
    try {
      // "100 people * 0.99": people are counted, not measured.
      const q = evaluateQuantity(calc.replace(/(\d+(?:\.\d+)?)\s*%/g, "($1/100)").replace(/(?<![A-Za-z])(?!ohms?\b|kohms?\b|volts?\b|watts?\b|joules?\b|newtons?\b|litres?\b|liters?\b)[a-z]{4,}(?![A-Za-z])/g, ""));
      if (q.value === 0) return null;
      const bare = !q.unit && mine.length === 1 && (closeEnough(q.value, mine[0], 0.01) || (/%/.test(message) && [100, 1].some((k) => closeEnough(q.value * k, mine[0], 0.03))));
      return bare || checkAgainst(q, message).ok ? q.unit : null;
    } catch {
      return null;
    }
  };
  const what = sums.gives.trim().slice(0, 120);
  const want = unitOf(expected);
  const direct = matches(sums.asked);
  // 1.2 mA is no resistance, whatever the model says was asked for.
  if (direct !== null) return want !== undefined && want !== direct && expected && /\d/.test(expected) ? { verdict: "ahead", note: what || "a value from later in the problem" } : { verdict: "right", note: "" };
  if (!what) return null;
  const other = matches(sums.sum);
  const unit = unitOf(message);
  // Another quantity, and the sum for it does not confirm the number. It may be the sum that is off.
  if (other === null) return want !== undefined && unit !== undefined && unit !== want ? { verdict: "aside", note: what } : null;
  // "4 kN" for the left support, when it is the right one that carries 4 kN, is a mix-up. "The right one carries 4 kN" is not.
  const named = message.replace(/[\d.]+\s*[A-Za-zµΩ%°/^]*/g, " ").split(/[^\p{L}]+/u).some((w) => w.length > 3 && what.toLowerCase().includes(w.toLowerCase()));
  if (!named && other === (want ?? unitOf(sums.asked))) return { verdict: "wrong", note: `That is ${what}, not what was asked for.` };
  return { verdict: "ahead", note: what };
}

export interface Reading {
  verdict: Verdict;
  /** What went wrong, for the tutor's eyes. */
  note: string;
}

/** Numbers settle themselves. Only a match counts: the expected value came from a model. */
export function matchesExpected(expected: string | undefined, message: string): boolean {
  if (!expected) return false;
  if (checkAnswer(expected, message).ok) return true;
  const want = numbersIn(expected);
  const got = numbersIn(message);
  if (want.length < 2 || got.length !== want.length) return false;
  return want.every((v, i) => Math.abs(got[i] - v) <= Math.max(0.02 * Math.abs(v), 0.0051));
}

export async function readStudent(cfg: ProviderConfig, message: string, state: TutorState, lastSaid: string, signal?: AbortSignal, about = ""): Promise<Reading> {
  const plain = readPlainly(message, state);
  if (plain) return { verdict: plain, note: "" };
  if (matchesExpected(state.expected, message)) return { verdict: "right", note: "" };
  const talk = `${about ? `The lesson is about: ${about.slice(0, 500)}\n\n` : ""}The tutor just explained: ${lastSaid.slice(-1400)}\n\nThe tutor asked: ${state.asked}`;
  if (/\d/.test(message) && message.length < 300) {
    try {
      const ask = (temperature: number) =>
        chatJson(cfg, [
          { role: "system", content: `A student answered a tutor's question with a number, perhaps for another quantity of the same problem than the one asked for. Say which quantity it is, and write the sums for a calculator. Percentages as decimals. Sums hold only numbers with units and + - * / ^ ( ), no names: "12 V / (4 kohm + 6 kohm)", "12 kN * 2 m / (6 m)". The student may be wrong: write the correct sum, whatever number the student gave.` },
          { role: "user", content: `${talk}\n\nThe student replied: ${message}` },
        ], Sums, { think: false, signal, temperature, maxTokens: 300 });
      const settled = settle(await ask(0), message, state.expected);
      if (settled?.verdict === "aside") {
        const again = settle(await ask(0.6), message, state.expected);
        return again?.verdict === "ahead" ? again : settled;
      }
      if (settled) return settled;
    } catch (e) {
      if (signal?.aborted) throw e;
    }
  }
  try {
    const j = await chatJson(
      cfg,
      [
        {
          role: "system",
          content: `You judge one reply a student gave to a tutor. Be fair and strict: wrong is wrong, however confident; different wording, notation, rounding or order is still right.
right = answers the question correctly. partly = correct but incomplete, or one part wrong. wrong = incorrect. confused = says they do not follow. question = asks something instead of answering. go_on = wants to continue. off_topic = unrelated chat.`,
        },
        {
          role: "user",
          content: `${talk}\n${state.expected ? `The tutor's expected answer (check it, it may be wrong): ${state.expected}\n` : ""}\nThe student replied: ${message}`,
        },
      ],
      Judged,
      { think: false, signal, temperature: 0 },
    );
    return { verdict: j.verdict, note: j.verdict === "wrong" || j.verdict === "partly" ? j.note : "" };
  } catch (e) {
    if (signal?.aborted) throw e;
    // The tutor can still answer; it just has to look at the reply itself.
    return { verdict: "question", note: "" };
  }
}
