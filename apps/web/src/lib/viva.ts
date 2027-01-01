import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import { insertCards } from "./cards";
import { getArtifact, getStudySet, recordAttempt, saveArtifact } from "./db";
import { contextWindows } from "./generate";
import { chatJson, type ProviderConfig } from "./llm/providers";
import { CITE_RULES, matchTokens, resolveCitation, retrieve, type Citation } from "./rag";
import { isQuantitative } from "./subject";
import { toYou } from "./tutor/teach";
import { markOf, type Exchange, type Said, type VivaResult, type VivaView } from "./viva-shared";

/**
 * Viva practice: an examiner asks out loud, follows up once when an answer is
 * thin, and says nothing about how it went until the end, as in the real one.
 * The model only says which points were made and in which words; the marks are
 * worked out here.
 */

interface Question {
  question: string;
  easier: string;
  points: string[];
  model: string;
  citation: Citation | null;
  exchanges: Exchange[];
  said?: Said[];
  wrong?: string;
}

export interface Viva {
  topic: string;
  startedAt: string;
  questions: Question[];
  at: number;
  cardsAdded?: number;
}

const QuestionsOut = z.object({
  questions: z.array(
    z.object({
      question: z.string().describe("Said out loud: one sentence, one thing asked, symbols named in words"),
      points: z.array(z.string()).describe("2 to 4 separate things a full answer says, each under 15 words"),
      model: z.string().describe("The answer a good student would say out loud, 2 to 4 sentences, covering every point"),
      easier: z.string().describe("The same question in simpler words, giving nothing away"),
      ref: z.string(),
      quote: z.string(),
    }),
  ),
});

/** Talk about the notes instead of the subject: nobody can answer that in an exam. */
const ABOUT_NOTES = /\b(?:the|these|this|your) (?:passages?|text|notes|slides?|material|lecture|document|author)\b|\baccording to\b/i;
/** Two questions in one. Hard to hold in mind when they are heard, so they come last. */
const DOUBLE = /\b(?:and|or) (?:what|why|how|when|where|which|who)\b/i;
const bare = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

export async function startViva(db: DatabaseSync, cfg: ProviderConfig, setId: string, opts: { topic: string; count: number }, now = new Date()): Promise<Viva> {
  const { topic, count } = opts;
  const found = topic ? [retrieve(db, setId, topic, 10)].filter((w) => w.text) : [];
  const wins = found.length ? found : contextWindows(db, setId);
  const parts = Math.min(wins.length, Math.max(1, Math.ceil(count / 4)), 3);
  const picked = Array.from({ length: parts }, (_, i) => wins[parts === 1 ? 0 : Math.round((i * (wins.length - 1)) / (parts - 1))]);
  const set = getStudySet(db, setId);
  const questions: Question[] = [];
  const asked = new Set<string>();
  for (const [i, ctx] of picked.entries()) {
    const want = Math.ceil((count - questions.length) / (parts - i));
    const numbers = isQuantitative(ctx.text);
    const out = await chatJson(
      cfg,
      [
        {
          role: "system",
          content: `You are an external examiner preparing a viva, the oral exam at the end of a course. Write ${want + 2} questions${topic ? ` on "${topic}"` : ""} from the passages, from basic to probing.
Ask for what is said, not written or calculated: what something is, why it is so, what happens if a condition changes, how two things differ, where it is used${numbers ? ", what a formula assumes, what unit or rough size to expect" : ""}. No sums to work out, no lists of more than four, no yes or no questions. Each question stands on its own and asks ONE thing: never join two questions with "and".
Each point answers that question directly and adds something the others do not. Points and model answers say only what the passages say: where the passages give no reason, do not make one up, ask something else.
Write points and model answers in plain words, with LaTeX between $ signs for a formula. Questions hold no LaTeX.
${CITE_RULES}`,
        },
        { role: "user", content: `${set ? `Course: "${set.title}"${set.subject ? ` (${set.subject})` : ""}.\n\n` : ""}Passages:\n${ctx.text}${questions.length ? `\n\nAsked already, do not repeat:\n${questions.map((q) => `- ${q.question}`).join("\n")}` : ""}` },
      ],
      QuestionsOut,
      { temperature: 0.5 },
    );
    let taken = 0;
    for (const q of [...out.questions].sort((a, b) => Number(DOUBLE.test(a.question)) - Number(DOUBLE.test(b.question)))) {
      const points = q.points.map((p) => p.trim()).filter(Boolean).slice(0, 4);
      const key = bare(q.question);
      if (taken >= want || !key || !points.length || !q.model.trim() || asked.has(key) || ABOUT_NOTES.test(q.question)) continue;
      asked.add(key);
      taken++;
      questions.push({ question: q.question.trim(), easier: q.easier.trim(), points, model: q.model.trim(), citation: resolveCitation(ctx, q.ref, q.quote), exchanges: [{ ask: q.question.trim() }] });
    }
  }
  if (!questions.length) throw new Error("No good questions came back. Try again, or pick another topic.");
  return keep(db, setId, { topic, startedAt: now.toISOString(), questions: questions.slice(0, count), at: 0 });
}

/** The same questions again, only those that did not go well. */
export function againViva(db: DatabaseSync, setId: string, now = new Date()): Viva {
  const old = getArtifact<Viva>(db, setId, "viva");
  const weak = old?.questions.filter((q) => markOf(resultOf(q)) < 0.75) ?? [];
  if (!old || !weak.length) throw new Error("There is nothing to go over again.");
  return keep(db, setId, {
    topic: old.topic,
    startedAt: now.toISOString(),
    at: 0,
    questions: weak.map(({ question, easier, points, model, citation }) => ({ question, easier, points, model, citation, exchanges: [{ ask: question }] })),
  });
}

function keep(db: DatabaseSync, setId: string, v: Viva): Viva {
  saveArtifact(db, setId, "viva", v);
  return v;
}

const Heard = z.object({
  points: z.array(
    z.object({
      n: z.number().int().describe("The number of the point"),
      words: z.string().describe("The student's own words that make this point, copied exactly. Empty if there are none"),
      said: z.enum(["full", "partly", "no"]),
    }),
  ),
  wrong: z.string().describe("Only if the student said something false, written to them: 'You said ..., but ...' with what is true, in under 25 words. Otherwise empty"),
  follow: z.string().describe("One short question that asks for the most important missing point or about the false statement, without giving the answer away"),
});

/** Credit needs the student's own words behind it. Small models otherwise give it for what the answer should have said. */
export function credit(heard: { n: number; words: string; said: Said }[], points: string[], answer: string): Said[] {
  const spoken = new Set(matchTokens(answer.toLowerCase()));
  return points.map((_, i) => {
    const h = heard.find((x) => x.n === i + 1);
    if (!h || h.said === "no") return "no";
    const words = matchTokens(h.words.toLowerCase());
    if (!words.length) return "no";
    return words.filter((w) => spoken.has(w)).length / words.length >= 0.7 ? h.said : "no";
  });
}

const PASS = /^\s*(?:(?:um+|uh+|er+|sorry|well|so)[\s,.]*)*(?:i (?:really |honestly )?(?:don'?t|do not) (?:know|remember)(?: (?:this|that|it|the answer|this one|sorry))*|(?:i(?:'m| am) )?not sure|no idea|no clue|pass|skip(?: (?:it|this|this one))?|i can'?t (?:remember|recall)|idk)[\s,.!]*(?:sorry|sir|ma'?am|please)?[\s.!]*$/i;
export const passes = (answer: string) => !answer.trim() || PASS.test(answer);

/** Ready to be asked out loud: one question, and not the one just asked. */
function probe(follow: string, q: Question): string | null {
  const f = follow.trim();
  if (f.length < 8 || !f.includes("?") || ABOUT_NOTES.test(f) || bare(f) === bare(q.question)) return null;
  return f.slice(0, f.indexOf("?") + 1);
}

/** How many times the examiner has spoken. Names the turn an answer belongs to. */
const turnOf = (v: Viva) => v.questions.slice(0, v.at + 1).reduce((n, q) => n + q.exchanges.length, 0);

/** One answer. A thin one gets a single follow-up, then the next question comes. */
export async function answerViva(db: DatabaseSync, cfg: ProviderConfig, setId: string, turn: number, answer: string, signal?: AbortSignal): Promise<Viva> {
  const v = getArtifact<Viva>(db, setId, "viva");
  const q = v?.questions[v.at];
  if (!v || !q) throw new Error("This viva is over. Start a new one.");
  // Sent twice, or from another window.
  if (turn !== turnOf(v)) return v;
  const open = q.exchanges[q.exchanges.length - 1];
  const passed = passes(answer);
  const exchanges = [...q.exchanges.slice(0, -1), { ...open, answer: passed ? "" : answer.trim() }];
  let next: Question = { ...q, exchanges };
  let follow: string | null = null;
  // Nothing new was said, so there is nothing new to judge.
  if (!passed) {
    const heard = await chatJson(
      cfg,
      [
        {
          role: "system",
          content: `You listen to one answer in an oral exam and note which points the student made. The words were taken down from speech, so forgive spelling, grammar, filler and misheard terms. Judge the meaning.
full = the student said it, in any words. partly = said vaguely or half of it. no = not said. Give no credit for what the student only hinted at, or for words that come from the examiner's question.
Leave "wrong" empty unless something the student said is plainly false. Leaving something out is not wrong.`,
        },
        {
          role: "user",
          content: `${exchanges.map((e) => `Examiner: ${e.ask}\nStudent: ${e.answer || "(no answer)"}`).join("\n")}\n\nPoints to listen for:\n${q.points.map((p, i) => `${i + 1}. ${p}`).join("\n")}\n\nA good answer, for comparison: ${q.model}`,
        },
      ],
      Heard,
      { temperature: 0, think: false, signal },
    );
    const said = credit(heard.points, q.points, exchanges.map((e) => e.answer).join(" "));
    next = { ...next, said, wrong: toYou(heard.wrong.trim().replace(/^(?:the )?student (?=said|claimed|stated)/i, "You ")).replace(/^(?:none|empty|n\/a|nothing)\.?$/i, "") };
    if (exchanges.length === 1 && markOf(resultOf(next)) < 0.75) follow = probe(heard.follow, q);
  }
  if (follow) next = { ...next, exchanges: [...exchanges, { ask: follow }] };
  const questions = v.questions.map((x, i) => (i === v.at ? next : x));
  // The model took its time: the student may have started another viva meanwhile.
  if (getArtifact<Viva>(db, setId, "viva")?.startedAt !== v.startedAt) throw new Error("A new viva was started. Reload the page to go on with it.");
  const after: Viva = { ...v, questions, at: follow ? v.at : v.at + 1 };
  return after.at >= questions.length ? finish(db, setId, after) : keep(db, setId, after);
}

/** Stops early. Questions that were never reached do not count. */
export function endViva(db: DatabaseSync, setId: string): Viva {
  const v = getArtifact<Viva>(db, setId, "viva");
  if (!v) throw new Error("There is no viva to end.");
  if (v.at >= v.questions.length) return v;
  const questions = v.questions
    .map((q) => ({ ...q, exchanges: q.exchanges.filter((e) => e.answer !== undefined) }))
    .filter((q) => q.exchanges.length > 0);
  if (!questions.length) throw new Error("Answer a question first.");
  return finish(db, setId, { ...v, questions, at: questions.length });
}

function resultOf(q: Question): VivaResult {
  return { question: q.question, exchanges: q.exchanges, points: q.points.map((point, i) => ({ point, said: q.said?.[i] ?? "no" })), wrong: q.wrong ?? "", model: q.model, citation: q.citation };
}

function finish(db: DatabaseSync, setId: string, v: Viva): Viva {
  const weak: Question[] = [];
  for (const q of v.questions) {
    const mark = markOf(resultOf(q));
    recordAttempt(db, { setId, activity: "viva", question: q.question, correct: mark >= 0.75, score: mark, given: q.exchanges.map((x) => x.answer).filter(Boolean).join("\n\n"), expected: q.model });
    if (mark < 0.75) weak.push(q);
  }
  const cardsAdded = insertCards(
    db,
    setId,
    weak.map((q) => ({ kind: "basic" as const, front: q.question, back: q.model, tag: v.topic || undefined, citation: q.citation, origin: "mistake" as const, status: "active" as const })),
  );
  return keep(db, setId, { ...v, cardsAdded });
}

/** What the page may see: not the points, until it is over. */
export function viewOf(v: Viva): VivaView {
  const over = v.at >= v.questions.length;
  const open = over ? undefined : v.questions[v.at];
  return {
    topic: v.topic,
    total: v.questions.length,
    at: v.at,
    turn: turnOf(v),
    talk: v.questions.slice(0, v.at + 1).flatMap((q) => q.exchanges),
    easier: open?.exchanges.length === 1 ? open.easier : undefined,
    probing: !!open && open.exchanges.length > 1,
    ...(over ? { results: v.questions.map(resultOf), cardsAdded: v.cardsAdded } : {}),
  };
}
