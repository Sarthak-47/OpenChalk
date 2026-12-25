import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import { getArtifact, getStudySet, saveArtifact } from "./db";
import { contextWindows } from "./generate";
import { evaluateQuantity, showQuantity } from "./math/units";
import { closeEnough } from "./math/verify";
import { chatJson, type ProviderConfig } from "./llm/providers";
import { HOSTS, WORDS_PER_MINUTE, type Podcast, type PodcastLine, type Recall } from "./podcast-shared";
import { resolveCitation, retrieve, type Context } from "./rag";
import { isQuantitative } from "./subject";

/**
 * Study podcast: two hosts talk through the student's material. Maya
 * explains; Dev is a fellow student who asks the questions a learner would
 * and sometimes gets things slightly wrong so Maya can correct him. Each line
 * points at the passage it comes from.
 */

export { HOSTS, PODCAST_LENGTHS, type Host, type Podcast, type PodcastLine, type Recall } from "./podcast-shared";

const WORDS_PER_PART = 380;
/** A recall question about every three minutes. */
const WORDS_PER_RECALL = 3 * WORDS_PER_MINUTE;

const PartOut = z.object({
  lines: z
    .array(
      z.object({
        host: z.enum(["A", "B"]).describe("A = Maya, who explains; B = Dev, the curious student"),
        text: z.string().describe("What the host says, as natural speech. No LaTeX, no markdown: say formulas in words"),
        formula: z.string().optional().describe("LaTeX of a formula to show on screen while this is said, if any"),
        ref: z.string().optional().describe("Passage label this line is based on, e.g. C2"),
      }),
    )
    .min(4),
});

const PlanOut = z.object({
  ideas: z
    .array(z.object({ idea: z.string().describe("One idea, in a few words"), depth: z.string().describe("What to say about it: why it is true, a picture of it, when it fails") }))
    .min(2)
    .describe("Different ideas, in teaching order. Never the same one twice"),
  mistake: z.string().describe("The mistake students make most often here, and why it is wrong"),
});

const ExampleOut = z.object({
  problem: z.string().describe("A small exam-style problem with real numbers and units, in one to three spoken sentences"),
  steps: z
    .array(
      z.object({
        finds: z.string().describe("What this step finds, such as: the current"),
        sum: z.string().describe('Calculator input with units and no names: "12 V / (4 kohm + 6 kohm)"'),
        unit: z.string().describe('Unit to give the result in, such as "mA". Empty for a plain number'),
        why: z.string().describe("Why this is the right thing to calculate, in under 20 words"),
      }),
    )
    .min(1)
    .max(4),
});

/** The steps with the calculator's results, or null when it could not work one of them out. */
export function workedOut(steps: z.infer<typeof ExampleOut>["steps"]): string[] | null {
  try {
    const done = steps.map((s) => {
      const q = evaluateQuantity(s.sum);
      if (!Number.isFinite(q.value)) throw new Error("no value");
      const shown = showQuantity(q, s.unit || undefined);
      return { sum: s.sum, value: parseFloat(shown), line: `${s.finds}: ${s.sum} = ${shown}. Why: ${s.why}` };
    });
    // A result that no later step uses leads nowhere.
    const used = (v: number, i: number) => done.slice(i + 1).some((d) => [...d.sum.matchAll(/\d+(?:\.\d+)?/g)].some((m) => closeEnough(Number(m[0]), v, 0.02)));
    return done.filter((d, i) => i === done.length - 1 || used(d.value, i)).map((d) => d.line);
  } catch {
    return null;
  }
}

/** A worked example for the hosts. The numbers come from the calculator, not from the writer. */
async function example(cfg: ProviderConfig, ctx: Context, title: string): Promise<string | null> {
  for (const temperature of [0.3, 0.8]) {
    const out = await chatJson(
      cfg,
      [
        { role: "system", content: `Set one short worked example for a study podcast about "${title}", using a formula from the passages. Choose easy, realistic numbers. Take only the steps that lead to what the problem asks for; the last one gives it. Every step is one sum for a calculator, written with numbers and units only: put in the numbers from the problem, never a name or "result of step 1".` },
        { role: "user", content: `Passages:\n${ctx.text}` },
      ],
      ExampleOut,
      { temperature, maxTokens: 900 },
    ).catch(() => null);
    const steps = out && workedOut(out.steps);
    if (steps) return `${out.problem}\n${steps.map((s, i) => `${i + 1}. ${s}`).join("\n")}`;
  }
  return null;
}

const wordsIn = (lines: { text: string }[]) => lines.reduce((n, l) => n + l.text.split(/\s+/).length, 0);

function partPrompt(part: number, parts: number, title: string, focus: string | undefined, previous: PodcastLine[], todo: string, words: number): string {
  const role =
    parts === 1
      ? "This is the whole episode: open with a one-line welcome and what the episode covers, teach, then close with a short recap of the key points."
      : part === 0
        ? `This is part 1 of ${parts}: open with a one-line welcome and what the episode covers, then start teaching.`
        : part === parts - 1
          ? `This is the last part (${part + 1} of ${parts}): continue naturally, then close with a short recap of the key points and a goodbye.`
          : `This is part ${part + 1} of ${parts}: continue naturally from where the conversation stopped. No welcome and no goodbye.`;
  const recent = previous.slice(-3).map((l) => `${HOSTS[l.host]}: ${l.text}`).join("\n");
  return `You write the script of a study podcast for engineering students about "${title}"${focus ? `, focused on ${focus}` : ""}.
Hosts: Maya (A) explains clearly with concrete engineering examples. Dev (B) is a fellow student: he asks the questions a learner would ask, tries to answer, and now and then makes a typical mistake that Maya corrects.
${role}
Talk about exactly this, in this order, and go into it properly: the reason behind it, a picture the listener can see, what happens when something changes.
${todo}
Write at least ${Math.round(words / 28)} turns of two to four sentences each, about ${words} words in all, alternating between the hosts. Every turn adds something new: never say again what was said before.
Use only the passages below. Say every formula in words (for example "V equals I R") and also give its LaTeX in "formula", only in the turn that says it. Give "ref" with the passage label each line is based on.
Never mention passages, labels, or that you were given text.${recent ? `\n\nThe conversation so far ended with:\n${recent}` : ""}`;
}

const FAREWELL = /\b(?:goodbye|good bye|bye|see you|thanks for listening|thank you for listening|until next time|that'?s (?:all|it) for|happy studying|good luck|to recap|in summary)\b/i;

export async function generatePodcast(
  db: DatabaseSync,
  cfg: ProviderConfig,
  setId: string,
  opts: { minutes: number; focus?: string },
  progress: (msg: string) => void = () => {},
): Promise<Podcast> {
  const set = getStudySet(db, setId);
  const title = opts.focus?.trim() || set?.title || "your material";
  const parts = Math.max(1, Math.round((opts.minutes * WORDS_PER_MINUTE) / WORDS_PER_PART));
  // With a focus, retrieve passages about it; otherwise walk through the material in order.
  const contexts: Context[] = opts.focus?.trim() ? [retrieve(db, setId, opts.focus, 8)] : contextWindows(db, setId, 9000);
  const ctxOf = (p: number) => contexts[Math.min(contexts.length - 1, Math.floor((p * contexts.length) / parts))];
  const lines: PodcastLine[] = [];
  const covered: string[] = [];
  // Parts that share a passage share one plan, so the second does not repeat the first.
  const plans = new Map<Context, { ideas: { idea: string; depth: string }[]; mistake: string } | null>();
  for (let p = 0; p < parts; p++) {
    const ctx = ctxOf(p);
    const sharing = Array.from({ length: parts }, (_, i) => i).filter((i) => ctxOf(i) === ctx);
    if (!plans.has(ctx)) {
      progress(`Planning the episode: part ${p + 1} of ${parts}…`);
      plans.set(
        ctx,
        await chatJson(
          cfg,
          [
            { role: "system", content: `Plan a study podcast about "${title}". List ${sharing.length * 2} to ${sharing.length * 2 + 1} different ideas from the passages worth talking about, the most important ones, in teaching order.${covered.length ? ` Already covered, so leave out: ${covered.join("; ")}.` : ""}` },
            { role: "user", content: `Passages:\n${ctx.text}` },
          ],
          PlanOut,
          { temperature: 0.3, maxTokens: 1200 },
        ).catch((e: Error) => {
          if (e.name === "AbortError") throw e;
          return null;
        }),
      );
    }
    const plan = plans.get(ctx);
    const turn = sharing.indexOf(p);
    const mine = plan?.ideas.filter((_, i) => Math.min(sharing.length - 1, Math.floor((i * sharing.length) / plan.ideas.length)) === turn) ?? [];
    // One worked example about every five minutes, never in the opening unless that is all there is.
    let worked: string | null = null;
    if ((p % 2 === 1 || parts === 1) && isQuantitative(ctx.text)) {
      progress(`Working out an example: part ${p + 1} of ${parts}…`);
      worked = await example(cfg, ctx, title);
    }
    const todo = [
      ...mine.map((i) => `- ${i.idea}: ${i.depth}`),
      ...(worked ? [`- A worked example. Maya reads out the problem with its numbers, Dev tries each step and says the sum and the result aloud, and Maya says why. The results come from a calculator, so use exactly these numbers:\n${worked}`] : []),
      ...(plan?.mistake && turn === sharing.length - 1 ? [`- The usual mistake, which Dev makes and Maya puts right: ${plan.mistake}`] : []),
    ].join("\n");
    covered.push(...mine.map((i) => i.idea));
    progress(`Writing the episode: part ${p + 1} of ${parts}…`);
    const start = lines.length;
    // Small models stop at two thirds of the length they were asked for: ask once more for what is missing.
    for (let missing = WORDS_PER_PART, go = 0; go < 2 && missing > WORDS_PER_PART * 0.25; go++, missing = WORDS_PER_PART - wordsIn(lines.slice(start))) {
      const more = go > 0;
      const out = await chatJson(
        cfg,
        [
          { role: "system", content: partPrompt(p, parts, title, opts.focus, lines, more ? `- Whatever of this is still missing or was only touched on:\n${todo}\n- Then a new everyday or engineering situation where it matters.` : todo || "- The main ideas of the passages", missing) },
          { role: "user", content: `Passages:\n${ctx.text}` },
        ],
        PartOut,
        { temperature: 0.7 },
      ).catch((e: Error) => {
        // The part is there, only shorter than planned.
        if (more && e.name !== "AbortError") return { lines: [] };
        throw e;
      });
      // What comes next goes on from here, so a goodbye in the middle has to go.
      if (more && out.lines.length > 2) while (lines.length - start > 4 && FAREWELL.test(lines.at(-1)!.text)) lines.pop();
      for (const l of out.lines) {
        const text = l.text.replace(/\$+/g, "").replace(/\[?C\d+\]?/g, "").trim();
        if (!text || (text.split(/\s+/).length > 8 && lines.some((x) => x.text.split(/\s+/).length > 8 && sameQuestion(x.text, text)))) continue;
        const formula = normalizeFormula(l.formula);
        lines.push({ host: l.host, text, formula: lines.slice(-4).some((x) => x.formula === formula) ? undefined : formula, citation: resolveCitation(ctx, l.ref, undefined) });
      }
    }
  }
  const podcast: Podcast = { title, minutes: opts.minutes, focus: opts.focus?.trim() || undefined, lines, generatedAt: new Date().toISOString() };
  // Saved before the questions are written, so a failure there never costs the episode.
  saveArtifact(db, setId, "podcast", podcast);
  return addRecalls(db, cfg, setId, podcast, progress);
}

const Candidate = z.object({
  question: z.string().describe("The question, as natural speech. No LaTeX, no markdown"),
  answer: z.string().describe("The answer in one or two spoken sentences. No LaTeX, no markdown"),
  formula: z.string().optional().describe("LaTeX of the formula in the answer, if any"),
  topic: z.string().describe("The topic in one to three words"),
  line: z.number().int().describe("Number of the line that gives the answer"),
});
const RecallOut = z.object({ questions: z.array(Candidate).min(1).describe("Three questions, each about a different idea, most important first") });

/**
 * Where to pause: about every three minutes, always after Maya has spoken so
 * a question of Dev's is not left hanging. The last stretch ends with the episode.
 */
export function recallStretches(lines: PodcastLine[]): { from: number; to: number }[] {
  const words = lines.map((l) => l.text.split(/\s+/).length);
  const total = words.reduce((a, b) => a + b, 0);
  const count = Math.max(1, Math.round(total / WORDS_PER_RECALL));
  const out: { from: number; to: number }[] = [];
  let from = 0;
  let sum = 0;
  for (let i = 0; i < lines.length; i++) {
    sum += words[i];
    if (i === lines.length - 1) out.push({ from, to: i });
    else if (out.length < count - 1 && sum >= (total * (out.length + 1)) / count && lines[i].host === "A") {
      out.push({ from, to: i });
      from = i + 1;
    }
  }
  return out;
}

/** Two questions that ask the same thing in nearly the same words. */
export function sameQuestion(a: string, b: string): boolean {
  const words = (q: string) =>
    new Set(q.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 3));
  const x = words(a);
  const y = words(b);
  const shared = [...x].filter((w) => y.has(w)).length;
  return shared / Math.max(1, Math.min(x.size, y.size)) >= 0.7;
}

/** Write the recall questions for an episode and save it with them. */
export async function addRecalls(
  db: DatabaseSync,
  cfg: ProviderConfig,
  setId: string,
  podcast: Podcast,
  progress: (msg: string) => void = () => {},
): Promise<Podcast> {
  const stretches = recallStretches(podcast.lines);
  const recalls: Recall[] = [];
  for (const [n, { from, to }] of stretches.entries()) {
    progress(`Writing recall questions: ${n + 1} of ${stretches.length}…`);
    const script = podcast.lines.slice(from, to + 1).map((l, i) => `${i + 1}. ${HOSTS[l.host]}: ${l.text}`).join("\n");
    const asked = recalls.map((r) => `- ${r.topic ? `${r.topic}: ` : ""}${r.question}`).join("\n");
    const repeats = (q: string) => recalls.some((r) => sameQuestion(r.question, q));
    const sameTopic = (t: string) => recalls.some((r) => r.topic?.toLowerCase() === t.trim().toLowerCase());
    // It may become a flashcard, where "what did Dev get wrong?" means nothing.
    const aboutShow = (o: { question: string; answer: string }) => /\b(Dev|Maya|episode|podcast)\b/.test(`${o.question} ${o.answer}`);
    try {
      const { questions } = await chatJson(
        cfg,
        [
          {
            role: "system",
            content: `A student is listening to a study podcast. The episode pauses here and asks one question so they recall what they just heard.
Write three to choose from, each about a different idea in the lines below: why it holds, when it applies, or what happens if something changes. Each is one short question with one clear answer that the lines give. Each must make sense on its own weeks later, so never mention Maya, Dev, the episode or step numbers. No trivia, no yes-or-no questions, and do not give the answer away.
Dev sometimes says something wrong and Maya corrects him: the answer must agree with Maya.${asked ? `\nAlready asked, so choose different topics:\n${asked}` : ""}`,
          },
          { role: "user", content: script },
        ],
        RecallOut,
        { temperature: 0.4 },
      );
      // Small models repeat themselves and mention the hosts even when told not to, so choose here.
      const usable = questions.filter((q) => !repeats(q.question) && !aboutShow(q));
      const out = usable.find((q) => !sameTopic(q.topic)) ?? usable[0];
      if (!out) continue;
      const clean = (t: string) => t.replace(/\$+/g, "").trim();
      if (!clean(out.question) || !clean(out.answer)) continue;
      recalls.push({
        after: to,
        question: clean(out.question),
        answer: clean(out.answer),
        formula: normalizeFormula(out.formula),
        topic: out.topic.trim() || undefined,
        citation: podcast.lines.slice(from, to + 1)[out.line - 1]?.citation ?? null,
      });
    } catch (e) {
      // One question short is fine; none at all means the model is not answering.
      if (n === stretches.length - 1 && recalls.length === 0) {
        progress(`No recall questions this time: ${(e as Error).message}`);
        return podcast;
      }
    }
  }
  const done: Podcast = { ...podcast, recalls };
  // A newer episode may have been made while these were being written.
  if (getArtifact<Podcast>(db, setId, "podcast")?.generatedAt === podcast.generatedAt) saveArtifact(db, setId, "podcast", done);
  return done;
}

/**
 * Small models sometimes write the spoken form into the LaTeX field
 * ("R_load equals R_th"). Turn common words into symbols, and drop the
 * formula if prose remains.
 */
export function normalizeFormula(raw: string | undefined): string | undefined {
  let f = (raw ?? "").trim().replace(/^\$+|\$+$/g, "").trim();
  if (!f) return undefined;
  const words: [RegExp, string][] = [
    [/\bis equal to\b|\bequals\b/gi, " = "],
    [/\bdivided by\b|\bover\b/gi, " / "],
    [/\bmultiplied by\b|\btimes\b/gi, " \\cdot "],
    [/\bplus\b/gi, " + "],
    [/\bminus\b/gi, " - "],
    [/\bsquared\b/gi, "^2"],
    [/\bcubed\b/gi, "^3"],
    [/\bsquare root of\b/gi, "\\sqrt "],
  ];
  for (const [re, sym] of words) f = f.replace(re, sym);
  // R_load → R_{load}: a multi-letter subscript needs braces.
  f = f.replace(/_([A-Za-z0-9]{2,})/g, "_{$1}");
  f = f.replace(/\s+\^/g, "^").replace(/\s{2,}/g, " ").trim();
  // Any remaining plain word of 4+ letters outside a command or \text{} means prose.
  const bare = f.replace(/\\[a-zA-Z]+(\{[^}]*\})?/g, " ").replace(/_\{[^}]*\}|_\w+/g, " ");
  if (/[a-zA-Z]{4,}/.test(bare)) return undefined;
  return f;
}

export function podcastToMarkdown(p: Podcast): string {
  const body = p.lines
    .map((l, i) => {
      const src = l.citation ? ` _(${l.citation.source}, ${l.citation.locator})_` : "";
      const f = l.formula ? `\n\n  $$${l.formula}$$` : "";
      const r = p.recalls?.find((x) => x.after === i);
      const q = r ? `\n\n> **Recall:** ${r.question}\n>\n> **Answer:** ${r.answer}` : "";
      return `**${HOSTS[l.host]}:** ${l.text}${src}${f}${q}`;
    })
    .join("\n\n");
  return `# ${p.title}\n\nOpenChalk study podcast · about ${p.minutes} minutes\n\n${body}\n`;
}
