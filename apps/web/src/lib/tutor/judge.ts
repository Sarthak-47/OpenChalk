import { z } from "zod";
import { chatJson, type ProviderConfig } from "../llm/providers";
import { checkAnswer, numbersIn } from "../math/verify";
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

export async function readStudent(cfg: ProviderConfig, message: string, state: TutorState, lastSaid: string, signal?: AbortSignal): Promise<Reading> {
  const plain = readPlainly(message, state);
  if (plain) return { verdict: plain, note: "" };
  if (matchesExpected(state.expected, message)) return { verdict: "right", note: "" };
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
          content: `The tutor just explained: ${lastSaid.slice(-900)}\n\nThe tutor asked: ${state.asked}\n${state.expected ? `The tutor's expected answer (check it, it may be wrong): ${state.expected}\n` : ""}\nThe student replied: ${message}`,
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
