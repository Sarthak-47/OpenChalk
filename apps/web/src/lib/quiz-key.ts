import { z } from "zod";
import { chatJson, type ProviderConfig } from "./llm/providers";
import { compute } from "./math/engine";

/**
 * A quiz with a wrong key teaches the wrong thing. Numerical keys come from
 * the calculator; the others have to survive a second, blind attempt.
 */

export interface Mcq {
  question: string;
  options: string[];
  answer: number;
  explanations: string[];
  compute?: string;
}

const NUMBER = /-?\d+(?:\.\d+)?(?:e-?\d+)?/i;

/** The one option holding this value, whatever its unit prefix, or null. */
export function optionWith(value: number, options: string[]): number | null {
  const hits = options.flatMap((o, i) => {
    const n = Number(NUMBER.exec(o.replace(/(\d),(?=\d{3})/g, "$1"))?.[0] ?? NaN);
    if (Number.isNaN(n)) return [];
    if (value === 0 || n === 0) return n === value ? [i] : [];
    if (Math.sign(n) !== Math.sign(value)) return [];
    const k = Math.round(Math.log10(n / value) / 3);
    return Math.abs(n / value / 1000 ** k - 1) < 0.02 && Math.abs(k) <= 4 ? [i] : [];
  });
  return hits.length === 1 ? hits[0] : null;
}

/** 0 to n - 1 in a random order. */
export function shuffle(n: number, random = Math.random): number[] {
  const order = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  return order;
}

/** Models like to put the right answer first; the student should not learn that. */
export function shuffled<T extends Mcq>(q: T, random = Math.random): T {
  const order = shuffle(q.options.length, random);
  return { ...q, options: order.map((i) => q.options[i]), explanations: order.map((i) => q.explanations[i]), answer: order.indexOf(q.answer) };
}

const Blind = z.object({
  answers: z.array(
    z.object({
      question: z.number().int(),
      working: z.string().describe("The working, in one or two short lines"),
      compute: z.string().optional().describe("Only when the answer is a number: the sum that gives it, from the numbers in the question, in base units, e.g. '12 / (2000 + 4000)'"),
      right: z.array(z.enum(["A", "B", "C", "D"])).describe("Every option that is right. Empty when none is"),
    }),
  ),
});

/** Thinking aloud that slipped into an explanation: "Wait, let me re-read…" */
const MUTTER = /\b(?:wait(?=\s*(?:[,.!:;…—–-]|let|no\b|what|the key)|$)|hmm|let'?s (?:re|look|try|check|see|calc|assume)|let me|re-?(?:read|calculat|check|evaluat|examin)|doesn'?t match (?:the|any)|thought trace|actually,)/i;

export const mutters = (text: string) => MUTTER.test(text);

/** Whether an explanation starts by calling its option right or wrong. */
export const claims = (e: string): boolean | null => (/^\W*(?:incorrect|wrong|false|not (?:correct|right|true))\b/i.test(e) ? false : /^\W*(?:correct|right|true)\b/i.test(e) ? true : null);

/**
 * A question to throw away before asking anyone: its explanations call another
 * option right too, or its own wrong, or the model was still arguing with
 * itself about the key.
 */
export function contradicts(q: Mcq): boolean {
  return new Set(q.options.map((o) => o.trim().toLowerCase())).size < q.options.length || mutters(q.explanations[q.answer]) || q.explanations.some((e, i) => claims(e) === (i !== q.answer));
}

/** "Passage C1 states" is a label from the prompt. Students have never seen it. */
export function withoutLabels(text: string): string {
  // C1 alone may be a capacitor: only in brackets, or after "stated in", is it a label.
  const bare = text.replace(/(\b(?:mentioned|found|described|stated|derived|given|shown|defined|explained|seen) in |\b(?:from|see|per|in|as)\s+(?=\[))\[?C\d+\]?(?:\s*(?:,|and|&|or)\s*(?:and\s+|or\s+)?\[?C\d+\]?)*/gi, "$1your material").replace(/\s*[[(]C\d+(?:\s*(?:,|and|&)\s*C\d+)*[\])]/g, "");
  return bare.replace(/(^|[.!?:]\s+)?\b(?:the\s+)?passages?\s+\[?C\d+\]?(?:\s*(?:,|and|&|or)\s*(?:passages?\s+)?\[?C\d+\]?)*/gi, (_, start?: string) => (start === undefined ? "your material" : `${start}Your material`));
}

/** Asks about a text the student does not have in front of them, or about how the paper is marked. */
export function leansOnText(question: string): boolean {
  return /\b(?:example|problem|case|values?|figure|table|calculation)s?\b[^.?]{0,40}\b(?:in|from|by) (?:the|your) (?:text|passages?|notes?|material|source|document)\b|\bpassages?\s+\[?C\d|\[C\d+\]|\b(?:according to|described in|mentioned in|as per) (?:the|your) (?:[a-z]+ )?(?:text|passages?|notes?|material)\b|\bthe (?:text|notes?|passages?) (?:says?|states?|notes?|mentions?|describes?)\b|\bexam(?:iner'?s?)? (?:note|tip|hint)|\b(?:how many|what) (?:marks?|penalty)\b|\bthe penalty\b[^.?]*\bmarks?\b/i.test(question);
}

/** The explanation up to where the model started muttering. */
export function tidied<T extends Mcq>(q: T): T {
  return {
    ...q,
    explanations: q.explanations.map((e) => {
      const at = MUTTER.exec(e)?.index;
      if (at === undefined) return e;
      const kept = /^[\s\S]*[.!](?=\s)/.exec(e.slice(0, at))?.[0] ?? "";
      return kept.length > 25 ? kept : "This does not follow from the material.";
    }),
  };
}

/** The questions whose key can be trusted, keys corrected by the calculator where it can. */
export async function checkKeys<T extends Mcq>(cfg: ProviderConfig, all: T[], passages: string): Promise<T[]> {
  const questions = all.filter((q) => !contradicts(q) && !leansOnText(q.question));
  const sums = questions.map((q) => q.compute?.trim() ?? "");
  const results = await Promise.all(sums.map((s) => (s ? compute([s]).catch(() => null) : null)));
  const settled = questions.map((q, i) => {
    const r = results[i]?.[0];
    const hit = r?.ok && r.numbers.length === 1 ? optionWith(r.numbers[0], q.options) : null;
    return hit === null ? null : { ...q, answer: hit, moved: hit !== q.answer };
  });
  const open = questions.map((_, i) => i).filter((i) => !settled[i] || settled[i]!.moved);
  if (open.length === 0) return questions;
  const list = open.map((i, n) => `${n + 1}. ${questions[i].question}\n${questions[i].options.map((o, k) => `${"ABCD"[k]}) ${o}`).join("\n")}`).join("\n\n");
  const blind = await chatJson(
    cfg,
    [
      { role: "system", content: "Answer each multiple choice question from the passages and your knowledge of the subject. Work it out first. List every option that is right: two options that say the same in other words are both right, and when the right value is not among the options, none is." },
      { role: "user", content: `Passages:\n${passages}\n\nQuestions:\n${list}` },
    ],
    Blind,
    { temperature: 0 },
  );
  const picked = new Map<number, number>();
  for (const a of blind.answers) {
    const i = open[a.question - 1];
    if (i === undefined || a.right.length !== 1) continue;
    const pick = "ABCD".indexOf(a.right[0]);
    // The sum has to agree as well, when the options are numbers.
    const numeric = questions[i].options.filter((o) => /^\W*-?\d/.test(o)).length === 4;
    const r = numeric && a.compute ? (await compute([a.compute]).catch(() => null))?.[0] : null;
    if (r?.ok && r.numbers.length === 1 && optionWith(r.numbers[0], questions[i].options) !== pick) continue;
    picked.set(i, pick);
  }
  return questions.flatMap((q, i) => {
    const key = settled[i]?.answer ?? q.answer;
    if (settled[i] && !settled[i]!.moved) return [q];
    // Explanations were written for the old key, so a moved key is dropped too.
    return picked.get(i) === key && key === q.answer ? [q] : [];
  });
}
