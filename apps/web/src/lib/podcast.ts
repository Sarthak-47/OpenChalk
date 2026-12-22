import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import { getArtifact, getStudySet, saveArtifact } from "./db";
import { contextWindows } from "./generate";
import { chatJson, type ProviderConfig } from "./llm/providers";
import { HOSTS, WORDS_PER_MINUTE, type Podcast, type PodcastLine, type Recall } from "./podcast-shared";
import { resolveCitation, retrieve, type Context } from "./rag";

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

function partPrompt(part: number, parts: number, title: string, focus: string | undefined, previous: PodcastLine[]): string {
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
Write about ${WORDS_PER_PART} words in short turns (one to three sentences each), alternating mostly between the hosts.
Use only the passages below. Say every formula in words (for example "V equals I R") and also give its LaTeX in "formula". Give "ref" with the passage label each line is based on.
Never mention passages, labels, or that you were given text.${recent ? `\n\nThe conversation so far ended with:\n${recent}` : ""}`;
}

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
  const lines: PodcastLine[] = [];
  for (let p = 0; p < parts; p++) {
    const ctx = contexts[Math.min(contexts.length - 1, Math.floor((p * contexts.length) / parts))];
    progress(`Writing the episode: part ${p + 1} of ${parts}…`);
    const out = await chatJson(
      cfg,
      [
        { role: "system", content: partPrompt(p, parts, title, opts.focus, lines) },
        { role: "user", content: `Passages:\n${ctx.text}` },
      ],
      PartOut,
      { temperature: 0.7 },
    );
    for (const l of out.lines) {
      const text = l.text.replace(/\$+/g, "").replace(/\[?C\d+\]?/g, "").trim();
      if (!text) continue;
      lines.push({ host: l.host, text, formula: normalizeFormula(l.formula), citation: resolveCitation(ctx, l.ref, undefined) });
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
