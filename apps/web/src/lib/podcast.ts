import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import { getStudySet, saveArtifact } from "./db";
import { contextWindows } from "./generate";
import { chatJson, type ProviderConfig } from "./llm/providers";
import { HOSTS, type Podcast, type PodcastLine } from "./podcast-shared";
import { resolveCitation, retrieve, type Context } from "./rag";

/**
 * Study podcast: two hosts talk through the student's material. Maya
 * explains; Dev is a fellow student who asks the questions a learner would
 * and sometimes gets things slightly wrong so Maya can correct him. Each line
 * points at the passage it comes from.
 */

export { HOSTS, PODCAST_LENGTHS, type Host, type Podcast, type PodcastLine } from "./podcast-shared";

const WORDS_PER_MINUTE = 150;
const WORDS_PER_PART = 380;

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
  saveArtifact(db, setId, "podcast", podcast);
  return podcast;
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
    .map((l) => {
      const src = l.citation ? ` _(${l.citation.source}, ${l.citation.locator})_` : "";
      const f = l.formula ? `\n\n  $$${l.formula}$$` : "";
      return `**${HOSTS[l.host]}:** ${l.text}${src}${f}`;
    })
    .join("\n\n");
  return `# ${p.title}\n\nOpenChalk study podcast · about ${p.minutes} minutes\n\n${body}\n`;
}
