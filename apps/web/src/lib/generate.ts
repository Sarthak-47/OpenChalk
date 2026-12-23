import { checkKeys, shuffled } from "./quiz-key";
import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import { allChunks, getStudySet, listSources, saveArtifact } from "./db";
import { insertCards, type CardInput } from "./cards";
import { chatJson, type ProviderConfig } from "./llm/providers";
import { cancelSignal } from "./llm/cancel";
import { CITE_RULES, labelChunks, resolveCitation, retrieve, windows, type Citation, type Context } from "./rag";

/**
 * Everything generated from a study set: notes, cards, quizzes, formula
 * sheets and written tests. Large sets are processed window by window so
 * a 300-page PDF works on a small local model, with progress reported.
 */

export type Progress = (msg: string) => void;
const noop: Progress = () => {};

const ENGINEERING = `The student is most likely an engineering student. Use LaTeX for all maths ($...$ inline, $$...$$ display). Keep units on every quantity. Prefer formulas, worked numbers and derivation steps over vague prose.`;

const cite = { ref: z.string().describe("Passage label, e.g. C2"), quote: z.string().describe("Exact phrase from that passage") };

export function contextWindows(db: DatabaseSync, setId: string, maxChars?: number): Context[] {
  const all = allChunks(db, setId);
  // Past papers ask questions rather than teach, so use them as material only when there is nothing else.
  const papers = new Set(listSources(db, setId).filter((s) => s.is_paper).map((s) => s.id));
  const teaching = all.filter((c) => !papers.has(c.source_id));
  const chunks = teaching.length ? teaching : all;
  if (chunks.length === 0) throw new Error("Add some material to this study set first.");
  return windows(chunks, maxChars).map(labelChunks);
}

function subjectLine(db: DatabaseSync, setId: string): string {
  const set = getStudySet(db, setId);
  return set ? `Study set: "${set.title}"${set.subject ? ` (${set.subject})` : ""}.` : "";
}

/* ---------------- notes ---------------- */

export const NOTE_LEVELS = {
  missed: "I missed class: plain words, build intuition first, define every term, one small example per idea.",
  standard: "Standard study notes: clear, complete, concise.",
  exam: "Exam depth: precise definitions, every formula with conditions and units, derivation outlines, common mistakes.",
} as const;
export type NoteLevel = keyof typeof NOTE_LEVELS;

const NotesOut = z.object({
  sections: z
    .array(
      z.object({
        heading: z.string(),
        points: z.array(z.object({ text: z.string().describe("One point, Markdown + LaTeX allowed"), ...cite })).min(1),
      }),
    )
    .min(1),
});

export interface NotePoint {
  text: string;
  citation: Citation | null;
}
export interface Notes {
  level: NoteLevel;
  generatedAt: string;
  /** Parts of the material the model failed on. */
  missing?: number;
  sections: { heading: string; points: NotePoint[] }[];
}

export async function generateNotes(db: DatabaseSync, cfg: ProviderConfig, setId: string, level: NoteLevel = "standard", progress = noop): Promise<Notes> {
  const wins = contextWindows(db, setId);
  const sections: Notes["sections"] = [];
  let missing = 0;
  for (let i = 0; i < wins.length; i++) {
    progress(`Writing notes: part ${i + 1} of ${wins.length}…`);
    // One bad part must not cost the student the others.
    const out = await chatJson(
      cfg,
      [
        {
          role: "system",
          content: `You write structured study notes from the student's own material. ${ENGINEERING}\nLevel: ${NOTE_LEVELS[level]}\n${CITE_RULES}`,
        },
        { role: "user", content: `${subjectLine(db, setId)}\n\nPassages:\n${wins[i].text}\n\nWrite notes with 2–6 sections covering these passages.` },
      ],
      NotesOut,
    ).catch((e: Error) => {
      if (cancelSignal(cfg)?.aborted || (i === wins.length - 1 && sections.length === 0)) throw e;
      missing++;
      return { sections: [] };
    });
    for (const s of out.sections) {
      sections.push({
        heading: s.heading,
        points: s.points.map((p) => ({ text: p.text, citation: resolveCitation(wins[i], p.ref, p.quote) })),
      });
    }
  }
  const notes: Notes = { level, generatedAt: new Date().toISOString(), sections, ...(missing && { missing }) };
  saveArtifact(db, setId, "notes", notes);
  return notes;
}

export function notesToMarkdown(title: string, notes: Notes): string {
  const lines = [`# ${title}`, ""];
  for (const s of notes.sections) {
    lines.push(`## ${s.heading}`, "");
    for (const p of s.points) {
      const c = p.citation ? ` _(${p.citation.source}, ${p.citation.locator}${p.citation.verified ? "" : ", unverified"})_` : "";
      lines.push(`- ${p.text}${c}`);
    }
    lines.push("");
  }
  return lines.join("\n");
}

/* ---------------- flashcards ---------------- */

const CardsOut = z.object({
  cards: z.array(
    z.object({
      kind: z.enum(["basic", "cloze", "derivation"]),
      front: z.string().describe("Question; for cloze, a sentence with ____ for the hidden part; for derivation, what to derive"),
      back: z.string().describe("Answer; for cloze, the hidden text; for derivation, the final result"),
      steps: z.array(z.string()).optional().describe("Derivation only: each step in order"),
      tag: z.string().describe("Short topic tag"),
      yield: z.enum(["high", "medium", "low"]).describe("How likely this is to be examined"),
      ...cite,
    }),
  ),
});

export async function generateCards(db: DatabaseSync, cfg: ProviderConfig, setId: string, progress = noop): Promise<number> {
  const wins = contextWindows(db, setId);
  let added = 0;
  for (let i = 0; i < wins.length; i++) {
    progress(`Choosing flashcards: part ${i + 1} of ${wins.length}…`);
    const out = await chatJson(
      cfg,
      [
        {
          role: "system",
          content: `You pick a SMALL set of high-value flashcards (at most 8 for these passages), not a dump. One idea per card. Mix kinds: "basic" Q&A, "cloze" fill-in-the-blank, and "derivation" cards that list each step of a derivation in order. Favour definitions, formulas with conditions, and results that exams ask for. ${ENGINEERING}\n${CITE_RULES}`,
        },
        { role: "user", content: `${subjectLine(db, setId)}\n\nPassages:\n${wins[i].text}` },
      ],
      CardsOut,
    );
    const order = { high: 0, medium: 1, low: 2 };
    const cards: CardInput[] = out.cards
      .sort((a, b) => order[a.yield] - order[b.yield])
      .slice(0, 8)
      .map((c) => ({
        kind: c.kind,
        front: c.front,
        back: c.back,
        steps: c.kind === "derivation" ? c.steps : undefined,
        tag: c.tag,
        citation: resolveCitation(wins[i], c.ref, c.quote),
      }));
    added += insertCards(db, setId, cards);
  }
  return added;
}

/* ---------------- quiz ---------------- */

const QuizOut = z.object({
  questions: z.array(
    z.union([
      z.object({
        type: z.literal("mcq"),
        question: z.string(),
        options: z.array(z.string()).length(4),
        explanations: z.array(z.string()).length(4).describe("Why each option is right or wrong. Work it out here first"),
        compute: z.string().optional().describe("Only when the answer is a number: the sum that gives it, from the numbers in the question, in base units, e.g. '12 / (2000 + 4000)'"),
        answer: z.number().int().min(0).max(3).describe("Index of the option your explanations show to be right"),
        ...cite,
      }),
      z.object({
        type: z.literal("blank"),
        sentence: z.string().describe("Sentence with ____ for the missing word or value"),
        answer: z.string(),
        accept: z.array(z.string()).describe("Other acceptable answers"),
        ...cite,
      }),
    ]),
  ),
});

export type QuizQuestion =
  | { type: "mcq"; id: string; question: string; options: string[]; answer: number; explanations: string[]; citation: Citation | null }
  | { type: "blank"; id: string; sentence: string; answer: string; accept: string[]; citation: Citation | null };

export async function generateQuiz(db: DatabaseSync, cfg: ProviderConfig, setId: string, count = 8, progress = noop, focus?: string): Promise<QuizQuestion[]> {
  const wins = focus ? [retrieve(db, setId, focus, 10)].filter((w) => w.text) : contextWindows(db, setId);
  if (wins.length === 0) return generateQuiz(db, cfg, setId, count, progress);
  // Spread questions across the material.
  const picked = wins.length <= 3 ? wins : [0, Math.floor(wins.length / 2), wins.length - 1].map((i) => wins[i]);
  // One or two spare, as questions with a doubtful key are left out.
  const per = Math.max(2, Math.ceil((count + 2) / picked.length));
  const out: QuizQuestion[] = [];
  for (let i = 0; i < picked.length; i++) {
    progress(`Writing questions: part ${i + 1} of ${picked.length}…`);
    const res = await chatJson(
      cfg,
      [
        {
          role: "system",
          content: `Write ${per} exam-style questions${focus ? ` on "${focus}"` : ""}: mostly multiple choice ("mcq", 4 options, plausible distractors based on common mistakes, an explanation for every option) plus some fill-in-the-blank ("blank"). Include numerical questions where the material has numbers. ${ENGINEERING}\n${CITE_RULES}`,
        },
        { role: "user", content: `${subjectLine(db, setId)}\n\nPassages:\n${picked[i].text}` },
      ],
      QuizOut,
    );
    progress(`Checking the answers: part ${i + 1} of ${picked.length}…`);
    const mcqs = res.questions.filter((q) => q.type === "mcq");
    const sound = new Set(await checkKeys(cfg, mcqs, picked[i].text).catch(() => mcqs));
    for (const q of res.questions) {
      const citation = resolveCitation(picked[i], q.ref, q.quote);
      const id = crypto.randomUUID();
      if (q.type === "mcq") {
        if (!sound.has(q)) continue;
        const m = shuffled(q);
        out.push({ type: "mcq", id, question: m.question, options: m.options, answer: m.answer, explanations: m.explanations, citation });
      }
      else out.push({ type: "blank", id, sentence: q.sentence, answer: q.answer, accept: q.accept, citation });
    }
  }
  const quiz = out.slice(0, count);
  if (quiz.length === 0) throw new Error("None of the questions passed the answer check. Try again.");
  saveArtifact(db, setId, "quiz", { generatedAt: new Date().toISOString(), questions: quiz });
  return quiz;
}

/** Lenient fill-in-the-blank check: case, spacing and punctuation ignored. */
export function blankCorrect(given: string, answer: string, accept: string[] = []): boolean {
  const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}.]+/gu, "");
  const g = norm(given);
  return g.length > 0 && [answer, ...accept].some((a) => norm(a) === g);
}

/* ---------------- formula sheet ---------------- */

const FormulasOut = z.object({
  formulas: z.array(
    z.object({
      name: z.string(),
      latex: z.string().describe("The formula in LaTeX, without $ delimiters"),
      variables: z.array(z.object({ symbol: z.string(), meaning: z.string(), unit: z.string() })),
      conditions: z.string().describe("When it applies; empty if always"),
      ...cite,
    }),
  ),
});

export interface Formula {
  name: string;
  latex: string;
  variables: { symbol: string; meaning: string; unit: string }[];
  conditions: string;
  citation: Citation | null;
}

export async function generateFormulas(db: DatabaseSync, cfg: ProviderConfig, setId: string, progress = noop): Promise<Formula[]> {
  const wins = contextWindows(db, setId);
  const all: Formula[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < wins.length; i++) {
    progress(`Collecting formulas: part ${i + 1} of ${wins.length}…`);
    const out = await chatJson(
      cfg,
      [
        {
          role: "system",
          content: `Extract every formula, law and key equation stated or derived in the passages, for a formula sheet. Give each variable's meaning and SI unit, and when the formula applies. Only formulas that appear in the passages. ${CITE_RULES}`,
        },
        { role: "user", content: `Passages:\n${wins[i].text}` },
      ],
      FormulasOut,
    );
    for (const f of out.formulas) {
      const key = f.latex.replace(/\s+/g, "");
      if (seen.has(key)) continue;
      seen.add(key);
      all.push({ name: f.name, latex: f.latex, variables: f.variables, conditions: f.conditions, citation: resolveCitation(wins[i], f.ref, f.quote) });
    }
  }
  saveArtifact(db, setId, "formulas", { generatedAt: new Date().toISOString(), formulas: all });
  return all;
}

/* ---------------- written tests ---------------- */

const TestOut = z.object({
  questions: z.array(
    z.object({
      question: z.string(),
      marks: z.number().int().min(1).max(20),
      scheme: z.array(z.object({ point: z.string(), marks: z.number() })).min(1).describe("Marking scheme: what earns marks"),
      ...cite,
    }),
  ),
});

export interface TestQuestion {
  id: string;
  question: string;
  marks: number;
  scheme: { point: string; marks: number }[];
  citation: Citation | null;
}

/** Evenly spaced picks, so a paper covers the start, middle and end of the material. */
function spread<T>(items: T[], n: number): T[] {
  if (items.length <= n) return items;
  return Array.from({ length: n }, (_, i) => items[Math.round((i * (items.length - 1)) / Math.max(1, n - 1))]);
}

export interface MockPaper {
  generatedAt: string;
  minutes: number;
  questions: TestQuestion[];
}

/**
 * A written test paper. "test" is quick practice from two parts of the
 * material; "mock" is a full timed paper drawn from across all of it.
 */
export async function generateTest(
  db: DatabaseSync,
  cfg: ProviderConfig,
  setId: string,
  count = 4,
  progress = noop,
  mode: { kind: "test" } | { kind: "mock"; minutes: number } = { kind: "test" },
): Promise<TestQuestion[]> {
  const wins = contextWindows(db, setId);
  const picked = mode.kind === "mock" ? spread(wins, Math.min(count, 5)) : wins.length <= 2 ? wins : [wins[0], wins[wins.length - 1]];
  const per = Math.max(1, Math.ceil(count / picked.length));
  const out: TestQuestion[] = [];
  for (let i = 0; i < picked.length; i++) {
    progress(`Setting the paper: part ${i + 1} of ${picked.length}…`);
    const res = await chatJson(
      cfg,
      [
        {
          role: "system",
          content: `Set ${per} written exam questions (short answer, explain, derive or solve a numerical) like a university semester paper, with 2 to 10 marks each and a marking scheme listing what earns each mark. ${ENGINEERING}\n${CITE_RULES}`,
        },
        { role: "user", content: `${subjectLine(db, setId)}\n\nPassages:\n${picked[i].text}` },
      ],
      TestOut,
    );
    for (const q of res.questions) {
      out.push({ id: crypto.randomUUID(), question: q.question, marks: q.marks, scheme: balance(q.scheme, q.marks), citation: resolveCitation(picked[i], q.ref, q.quote) });
    }
  }
  const test = out.slice(0, count);
  if (mode.kind === "mock") {
    saveArtifact(db, setId, "mock", { generatedAt: new Date().toISOString(), minutes: mode.minutes, questions: test } satisfies MockPaper);
  } else {
    saveArtifact(db, setId, "test", { generatedAt: new Date().toISOString(), questions: test });
  }
  return test;
}

/** Make a scheme add up to the question's marks, in half marks. */
export function balance(scheme: TestQuestion["scheme"], marks: number): TestQuestion["scheme"] {
  const sum = scheme.reduce((a, s) => a + Math.max(0, s.marks), 0);
  if (Math.abs(sum - marks) < 1e-9 && scheme.every((s) => s.marks > 0)) return scheme;
  const out = scheme.map((s) => ({ ...s, marks: Math.max(0.5, Math.round((sum > 0 ? (Math.max(0, s.marks) * marks) / sum : marks / scheme.length) * 2) / 2) }));
  // What rounding left over goes to the biggest point.
  const big = out.reduce((a, s) => (s.marks > a.marks ? s : a));
  big.marks = Math.max(0.5, big.marks + marks - out.reduce((a, s) => a + s.marks, 0));
  return out;
}

export const GradeOut = z.object({
  awarded: z
    .array(z.object({ point: z.number().int().describe("Number of the point in the marking scheme"), comment: z.string().describe("What in the answer earns it, or why only part"), marks: z.number() }))
    .describe("One entry per scheme point the answer earns marks for"),
  missing: z.array(z.string()).describe("What the answer needed but did not have"),
  feedback: z.string().describe("Two or three sentences: what was good, what to fix"),
});

export interface Grade {
  score: number;
  outOf: number;
  awarded: { point: string; marks: number; comment: string }[];
  missing: string[];
  feedback: string;
}

/** The model used for grading: the grading model if one is set, else the main model. */
export function gradingConfig(cfg: ProviderConfig): ProviderConfig {
  return cfg.gradingModel ? { ...cfg, model: cfg.gradingModel } : cfg;
}

export async function gradeAnswer(cfg: ProviderConfig, q: TestQuestion, answer: string, appeal?: string): Promise<Grade> {
  const scheme = balance(q.scheme, q.marks);
  const res = await chatJson(
    gradingConfig(cfg),
    [
      {
        role: "system",
        content: `You are a fair examiner. Grade meaning, not wording: accept paraphrases and equivalent methods. Award marks only per the scheme; a point may get partial marks. ${
          appeal ? "The student has appealed. Marks are for what the ANSWER says, never for what the appeal adds. Raise a mark only if the appeal shows the written answer already meets that point (in other words, or by a valid alternative method). Ideas that appear only in the appeal, or that the student says they \"implied\" or \"meant\", earn nothing: say so in the comment." : ""
        }`,
      },
      {
        role: "user",
        content: `Question (${q.marks} marks): ${q.question}\n\nMarking scheme:\n${scheme.map((s, i) => `${i + 1}. ${s.point} [${s.marks}]`).join("\n")}\n\nStudent answer:\n${answer || "(blank)"}${appeal ? `\n\nStudent's appeal:\n${appeal}` : ""}`,
      },
    ],
    GradeOut,
    // The same answer must get the same mark every time.
    { think: true, temperature: 0 },
  );
  // Each point counts once, for no more than it is worth.
  const awarded = scheme.flatMap((s, i) => {
    const a = res.awarded.find((x) => x.point === i + 1);
    return a && a.marks > 0 ? [{ point: s.point, comment: a.comment, marks: Math.min(a.marks, s.marks) }] : [];
  });
  const score = Math.min(q.marks, Math.round(awarded.reduce((t, a) => t + a.marks, 0) * 2) / 2);
  return { score, outOf: q.marks, awarded, missing: res.missing, feedback: res.feedback };
}

/* ---------------- "first 5 minutes" ---------------- */

const FirstOut = z.object({
  task: z.string().describe("One tiny concrete task that takes about five minutes"),
  why: z.string().describe("One sentence: why this is the right first step"),
});

export async function firstFiveMinutes(db: DatabaseSync, cfg: ProviderConfig, setId: string, goal: string) {
  const ctx = labelChunks(allChunks(db, setId).slice(0, 6));
  return chatJson(cfg, [
    {
      role: "system",
      content:
        "The student is stuck or procrastinating. Turn their goal into ONE tiny task they can start right now and finish in five minutes (e.g. 'Write the three assumptions of Bernoulli's equation from memory, then check slide 4'). Concrete, physical, no planning tasks.",
    },
    { role: "user", content: `${subjectLine(db, setId)}\nGoal: ${goal || "start studying this set"}\n\nMaterial preview:\n${ctx.text.slice(0, 4000)}` },
  ], FirstOut);
}
