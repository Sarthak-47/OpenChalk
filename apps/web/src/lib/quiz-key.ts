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

/** Models like to put the right answer first; the student should not learn that. */
export function shuffled<T extends Mcq>(q: T, random = Math.random): T {
  const order = q.options.map((_, i) => i);
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  return { ...q, options: order.map((i) => q.options[i]), explanations: order.map((i) => q.explanations[i]), answer: order.indexOf(q.answer) };
}

const Blind = z.object({
  answers: z.array(z.object({ question: z.number().int(), working: z.string().describe("One short line"), option: z.enum(["A", "B", "C", "D", "none"]) })),
});

/** The questions whose key can be trusted, keys corrected by the calculator where it can. */
export async function checkKeys<T extends Mcq>(cfg: ProviderConfig, questions: T[], passages: string): Promise<T[]> {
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
      { role: "system", content: "Answer each multiple choice question from the passages and your knowledge of the subject. Work it out first. Say \"none\" when no option is right or more than one is." },
      { role: "user", content: `Passages:\n${passages}\n\nQuestions:\n${list}` },
    ],
    Blind,
    { temperature: 0 },
  );
  const picked = new Map(blind.answers.map((a) => [open[a.question - 1], "ABCD".indexOf(a.option)]));
  return questions.flatMap((q, i) => {
    const key = settled[i]?.answer ?? q.answer;
    if (settled[i] && !settled[i]!.moved) return [q];
    // Explanations were written for the old key, so a moved key is dropped too.
    return picked.get(i) === key && key === q.answer ? [q] : [];
  });
}
