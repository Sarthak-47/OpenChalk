import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import { insertCards } from "./cards";
import { getArtifact, getStudySet, recordAttempt, saveArtifact } from "./db";
import { answered, markOne, minutesFor, type Answers, type Asked, type GateQuestion, type GateView } from "./gate-shared";
import { contextWindows, spread, type Progress } from "./generate";
import { cancelSignal } from "./llm/cancel";
import { chatJson, type ProviderConfig } from "./llm/providers";
import { compute } from "./math/engine";
import { evaluateQuantity, parseUnit } from "./math/units";
import { checkKeys, claims, leansOnText, mutters, shuffle, tidied, withoutLabels } from "./quiz-key";
import { CITE_RULES, resolveCitation } from "./rag";
import { styleFor } from "./subject";

export interface GatePaper {
  generatedAt: string;
  minutes: number;
  questions: GateQuestion[];
  done?: { answers: Answers; seconds: number; cardsAdded: number };
}

const cite = { ref: z.string().describe("Passage label, e.g. C2"), quote: z.string().describe("Exact phrase from that passage") };
const marks = z.number().int().min(1).max(2).describe("1 for recall or a single step, 2 when it takes several steps");
const options = z.array(z.string()).length(4);

const PaperOut = z.object({
  questions: z.array(
    z.union([
      z.object({
        type: z.literal("one"),
        question: z.string(),
        options,
        explanations: z.array(z.string()).length(4).describe("For each option: 'True.' or 'False.', then why in one short sentence. Work it out here first"),
        compute: z.string().optional().describe("Only when the answer is a number: the sum that gives it, from the numbers in the question, in base units, e.g. '12 / (2000 + 4000)'"),
        answer: z.number().int().min(0).max(3).describe("Index of the one right option"),
        marks,
        ...cite,
      }),
      z.object({
        type: z.literal("many"),
        question: z.string().describe("Ends with: which of these are true? or the like"),
        options: options.describe("Four separate statements, each clearly true or clearly false"),
        explanations: z.array(z.string()).length(4).describe("For each option: 'True.' or 'False.', then why in one short sentence"),
        answers: z.array(z.number().int().min(0).max(3)).min(1).max(4).describe("Indexes of all options that are true"),
        marks,
        ...cite,
      }),
      z.object({
        type: z.literal("number"),
        question: z.string().describe("Gives every value needed and asks for one number. Names the unit wanted"),
        unit: z.string().describe("The unit wanted, e.g. 'mA'. Empty when it is a plain number"),
        working: z.string().describe("The working, short, with LaTeX"),
        compute: z.string().describe("The sum that gives it, only numbers from the question, in base units, e.g. '12 / (2000 + 4000)'"),
        value: z.number().describe("The answer in the unit wanted"),
        marks,
        ...cite,
      }),
    ]),
  ),
});
type Written = z.infer<typeof PaperOut>["questions"][number];
type Of<T extends Written["type"]> = Extract<Written, { type: T }>;

const Blind = z.object({
  answers: z.array(
    z.object({
      question: z.number().int(),
      working: z.string().describe("The working, or for each statement whether it is true, in short lines"),
      right: z.array(z.enum(["A", "B", "C", "D"])).describe("For statements: every one that is true. Empty for a number"),
      compute: z.string().optional().describe("For a number: the sum that gives it, in base units, e.g. '12 / (2000 + 4000)'"),
      value: z.number().optional().describe("For a number: the answer in the unit wanted"),
    }),
  ),
});

const near = (a: number, b: number, by: number) => a !== 0 && b !== 0 && Math.abs(a / b - 1) <= by;

/** The sums' results, or null where one cannot be worked out. */
async function valuesOf(sums: (string | undefined)[]): Promise<(number | null)[]> {
  return Promise.all(
    sums.map(async (s) => {
      if (!s?.trim()) return null;
      const exact = (await compute([s]).catch(() => null))?.[0];
      if (exact) return exact.ok && exact.numbers.length === 1 && Number.isFinite(exact.numbers[0]) ? exact.numbers[0] : null;
      try {
        return evaluateQuantity(s).value;
      } catch {
        return null;
      }
    }),
  );
}

/** A sum's result in the unit asked for. Models sometimes write the sum in that unit already: their own answer shows which. */
export function inUnit(result: number, unit: string, stated: number | undefined): number {
  const u = parseUnit(unit);
  const converted = u && !u.celsius ? result / u.factor : result;
  return stated !== undefined && near(result, stated, 0.05) && !near(converted, stated, 0.05) ? result : converted;
}

/** How exactly a number has to be given, and what counts as right. Null for one nobody would type. */
export function range(key: number): { answer: number; low: number; high: number; decimals: number } | null {
  const size = Math.abs(key);
  if (!Number.isFinite(key) || size < 0.001 || size >= 1e7) return null;
  if (Math.abs(key - Math.round(key)) < 1e-9 * Math.max(1, size)) return { answer: Math.round(key), low: Math.round(key), high: Math.round(key), decimals: 0 };
  const decimals = size >= 100 ? 1 : size >= 0.1 ? 2 : 4;
  // One in a hundred either way, as real keys allow, and never less than the rounding asked for.
  const slack = Math.max(size * 0.01, 0.5001 * 10 ** -decimals);
  return { answer: Number(key.toFixed(decimals)), low: key - slack, high: key + slack, decimals };
}

/** Statements whose explanations say something else than the key. */
const unsound = (q: Of<"many">) =>
  new Set(q.options.map((o) => o.trim().toLowerCase())).size < 4 || q.explanations.some((e, i) => mutters(e) || claims(e) === !q.answers.includes(i));

/** The questions of one part that can be trusted. Every key has to come out the same a second time, without being seen. */
async function trusted(cfg: ProviderConfig, written: Written[], passages: string): Promise<{ q: Written; key?: number }[]> {
  const ones = written.filter((q): q is Of<"one"> => q.type === "one");
  const rest = written.filter((q): q is Of<"many"> | Of<"number"> => q.type !== "one" && !leansOnText(q.question) && !(q.type === "many" ? unsound(q) : mutters(q.working)));
  const good: { q: Written; key?: number }[] = ones.length ? (await checkKeys(cfg, ones, passages)).map((q) => ({ q })) : [];
  if (!rest.length) return good;
  const list = rest.map((q, n) => `${n + 1}. ${q.question}${q.type === "many" ? `\n${q.options.map((o, k) => `${"ABCD"[k]}) ${o}`).join("\n")}` : `\n(a number${q.unit ? ` in ${q.unit}` : ""})`}`).join("\n\n");
  const blind = await chatJson(
    cfg,
    [
      { role: "system", content: "Answer each exam question from the passages and your knowledge of the subject. Under statements, judge each one alone: any number of them can be true. Where a number is asked for, work it out step by step." },
      { role: "user", content: `Passages:\n${passages}\n\nQuestions:\n${list}` },
    ],
    Blind,
    { temperature: 0 },
  );
  const second = rest.map((_, i) => blind.answers.find((a) => a.question === i + 1));
  const [keys, checks] = await Promise.all([valuesOf(rest.map((q) => (q.type === "number" ? q.compute : undefined))), valuesOf(second.map((a) => a?.compute))]);
  rest.forEach((q, i) => {
    const a = second[i];
    if (!a) return;
    if (q.type === "many") {
      if (new Set(q.answers).size === a.right.length && a.right.every((l) => q.answers.includes("ABCD".indexOf(l)))) good.push({ q });
      return;
    }
    if (keys[i] === null) return;
    const key = inUnit(keys[i]!, q.unit, q.value);
    const again = checks[i] === null ? a.value : inUnit(checks[i]!, q.unit, a.value);
    if (again !== undefined && near(key, again, 0.01)) good.push({ q, key });
  });
  // In the order they were written.
  return good.sort((x, y) => written.indexOf(x.q) - written.indexOf(y.q));
}

/** What most questions say, whatever they are about. */
const STOCK = new Set("a an the of and or in on for to with is are be by at its which what following these statements statement true correct correctly describes regarding consider about find calculate given two".split(" "));
const words = (s: string) => new Set((s.toLowerCase().match(/[\p{L}\p{N}.]+/gu) ?? []).filter((w) => !STOCK.has(w)));
/** The same question with a word or a number changed adds nothing to a paper. */
export function alike(a: string, b: string): boolean {
  const [x, y] = [words(a), words(b)];
  const both = [...x].filter((w) => y.has(w)).length;
  return both / Math.max(1, Math.min(x.size, y.size)) > 0.8;
}

export async function generateGate(db: DatabaseSync, cfg: ProviderConfig, setId: string, count: number, progress: Progress = () => {}): Promise<GateView> {
  const wins = contextWindows(db, setId);
  const tries = Math.ceil(count / 3) + 3;
  const parts = spread(wins, tries);
  const set = getStudySet(db, setId);
  const out: GateQuestion[] = [];
  let dry = 0;
  for (let i = 0; i < tries && out.length < count && dry < 3; i++) {
    const part = parts[i % parts.length];
    const ask = Math.min(6, count - out.length + 2);
    const before = out.length;
    progress(`Setting the paper: ${out.length} of ${count} questions ready…`);
    try {
      const res = await chatJson(
        cfg,
        [
          {
            role: "system",
            content: `Set ${ask} questions for a GATE-style engineering paper: about half "one" (one right option of four, the others being what common mistakes lead to), ${Math.max(1, Math.round(ask / 4))} "many" (one or more of four statements are true) and ${Math.max(1, Math.round(ask / 4))} "number" (a calculation whose answer is typed in). When the material has nothing to calculate, set "one" instead of "number". Test understanding and use, not the wording of the notes: change the numbers and the situation. Every question stands on its own, with all the values it needs: the student sees no passages, so never point to a text, a figure, an example or a label such as C2. Ask about the subject itself, never about its history, who published what, marks, exam tips or the notes. ${styleFor(part.text)}\n${CITE_RULES}`,
          },
          {
            role: "user",
            content: `${set ? `Study set: "${set.title}"${set.subject ? ` (${set.subject})` : ""}.\n\n` : ""}Passages:\n${part.text}${out.length ? `\n\nAlready on the paper, so ask about something else:\n${out.slice(-20).map((q) => `- ${q.question.slice(0, 160)}`).join("\n")}` : ""}`,
          },
        ],
        PaperOut,
      );
      progress(`Checking the answers: ${out.length} of ${count} questions ready…`);
      for (const { q, key } of await trusted(cfg, res.questions, part.text)) {
        const question = withoutLabels(q.question);
        if (out.some((o) => alike(o.question, question))) continue;
        const base = { id: crypto.randomUUID(), question, marks: (q.marks === 2 ? 2 : 1) as 1 | 2, citation: resolveCitation(part, q.ref, q.quote) };
        if (q.type === "number") {
          const r = range(key!);
          if (r) out.push({ ...base, type: "number", unit: parseUnit(q.unit)?.label ?? q.unit.trim(), working: withoutLabels(q.working), ...r });
          continue;
        }
        const order = shuffle(4);
        const explanations = (q.type === "one" ? tidied(q) : q).explanations.map(withoutLabels);
        const right = q.type === "one" ? [q.answer] : q.answers;
        out.push({ ...base, type: q.type, options: order.map((k) => q.options[k]), explanations: order.map((k) => explanations[k]), answers: order.flatMap((k, at) => (right.includes(k) ? [at] : [])) });
      }
    } catch (e) {
      // One part the model stumbles over costs that part only.
      if (cancelSignal(cfg)?.aborted || (out.length === 0 && (dry === 2 || !/ran out of room|valid JSON/i.test((e as Error).message)))) throw e;
    }
    dry = out.length === before ? dry + 1 : 0;
  }
  if (!out.length) throw new Error("None of the questions passed the answer check. Try again, or choose a stronger model in Settings.");
  // One-mark questions come first, as in the real paper.
  const questions = out.slice(0, count).sort((a, b) => a.marks - b.marks);
  if (questions.length < count) progress(`${questions.length} questions passed the answer check, not ${count}. The time is set to match.`, "warning");
  const paper: GatePaper = { generatedAt: new Date().toISOString(), minutes: minutesFor(questions.length), questions };
  saveArtifact(db, setId, "gate", paper);
  return viewOf(paper);
}

export function viewOf(p: GatePaper): GateView {
  const questions = p.questions.map((q): Asked => ({ id: q.id, type: q.type, question: q.question, marks: q.marks, ...(q.type === "number" ? { unit: q.unit, decimals: q.decimals } : { options: q.options }) }));
  return { generatedAt: p.generatedAt, minutes: p.minutes, questions, ...(p.done && { done: { ...p.done, questions: p.questions } }) };
}

const letter = (i: number) => "ABCD"[i];
/** The question with its options, for a flashcard or the list of mistakes. */
const whole = (q: GateQuestion) => (q.type === "number" ? q.question : `${q.question} ${q.options.map((o, i) => `(${letter(i)}) ${o}`).join(" ")}`);
const keyOf = (q: GateQuestion) =>
  q.type === "number" ? `**${q.answer}${q.unit ? ` ${q.unit}` : ""}**\n\n${q.working}` : q.answers.map((i) => `**(${letter(i)}) ${q.options[i]}**\n\n${q.explanations[i]}`).join("\n\n");

function load(db: DatabaseSync, setId: string, generatedAt: string): GatePaper {
  const paper = getArtifact<GatePaper>(db, setId, "gate");
  if (!paper || paper.generatedAt !== generatedAt) throw new Error("This paper has been replaced by a newer one. Reload the page.");
  return paper;
}

export function handIn(db: DatabaseSync, setId: string, sent: { generatedAt: string; answers: Answers; seconds: number }): GateView {
  const paper = load(db, setId, sent.generatedAt);
  // Handed in twice, by the clock and by hand: the first one counts.
  if (paper.done) return viewOf(paper);
  const missed: GateQuestion[] = [];
  for (const q of paper.questions) {
    const a = sent.answers[q.id];
    // An empty answer says nothing about what the student believes.
    if (!answered(q.type, a)) continue;
    const correct = markOne(q, a).outcome === "right";
    if (!correct) missed.push(q);
    const given = q.type === "number" ? `${a.typed!.trim()}${q.unit ? ` ${q.unit}` : ""}` : a.picked!.filter((i) => q.options[i] !== undefined).map((i) => `(${letter(i)}) ${q.options[i]}`).join("\n\n");
    recordAttempt(db, { setId, activity: "gate", question: whole(q), correct, score: correct ? 1 : 0, given, expected: keyOf(q) });
  }
  const cardsAdded = missed.length ? insertCards(db, setId, missed.map((q) => ({ kind: "basic", front: whole(q), back: keyOf(q), tag: "missed", citation: q.citation, origin: "mistake", status: "active" }))) : 0;
  const answers = Object.fromEntries(paper.questions.flatMap((q) => (sent.answers[q.id] ? [[q.id, sent.answers[q.id]]] : [])));
  const done: GatePaper = { ...paper, done: { answers, seconds: Math.min(sent.seconds, paper.minutes * 60), cardsAdded } };
  saveArtifact(db, setId, "gate", done);
  return viewOf(done);
}

/** The same questions once more, from an empty sheet. */
export function sitAgain(db: DatabaseSync, setId: string, generatedAt: string): GateView {
  const { minutes, questions } = load(db, setId, generatedAt);
  const fresh: GatePaper = { generatedAt: new Date().toISOString(), minutes, questions };
  saveArtifact(db, setId, "gate", fresh);
  return viewOf(fresh);
}
