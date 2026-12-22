import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import { listCards } from "./cards";
import { getArtifact, listSources, saveArtifact, sourceChunks, type ChunkRow } from "./db";
import { topicStats } from "./exam";
import { mapRows, OTHER, topicKey, type ExamMap, type MapRow, type MappedPaper, type PaperQuestion } from "./exam-map";
import { chatJson, type ProviderConfig } from "./llm/providers";
import { normalizeForMatch, windows } from "./rag";

/** Reading past papers: copy out the questions, check them against the paper, then sort them into topics. */

const PaperOut = z.object({
  questions: z.array(
    z.object({
      number: z.string().describe('Question number as printed, e.g. "2(a)"'),
      text: z.string().describe("The question, copied from the paper"),
      marks: z.number().nullable().describe("Marks printed for this question or part, or null if none are printed"),
    }),
  ),
});

const TopicsOut = z.object({
  topics: z.array(z.string()).describe("The topics, two to four words each"),
  items: z.array(z.object({ item: z.number().int(), topic: z.string().describe("One of the topics, word for word") })).describe("Every item in order"),
});

const PlacedOut = z.object({
  items: z.array(z.object({ item: z.number().int(), topic: z.string().describe('An exam topic from the list, or "none"') })),
});

const MAX_PER_SORT = 40;

const wordsOf = (s: string) => normalizeForMatch(s).split(" ").filter((w) => w.length > 2);

/** The passage a question came from, or null when the paper does not contain it. */
export function findInPaper(chunks: ChunkRow[], question: string): ChunkRow | null {
  const words = [...new Set(wordsOf(question))];
  if (words.length < 2) return null;
  let best: ChunkRow | null = null;
  let top = 0;
  chunks.forEach((c, i) => {
    // A question can run over into the next passage.
    const here = new Set(wordsOf(`${c.text} ${chunks[i + 1]?.text ?? ""}`));
    const own = new Set(wordsOf(c.text));
    const hit = words.filter((w) => here.has(w)).length / words.length;
    const score = hit + words.filter((w) => own.has(w)).length / words.length / 10;
    if (hit >= 0.75 && score > top) {
      top = score;
      best = c;
    }
  });
  return best;
}

/** Keep marks only when the paper prints them, alone or as a sum like (7+7). */
export function printedMarks(text: string, marks: number | null): number | null {
  if (marks === null || marks <= 0 || marks > 100) return null;
  if (new RegExp(`(^|[^\\d.])${String(marks).replace(".", "\\.")}([^\\d.]|\\.?$|\\.\\D)`, "m").test(text)) return marks;
  const sums = text.match(/\d+(?:\s*\+\s*\d+)+/g) ?? [];
  return sums.some((s) => s.split("+").reduce((a, n) => a + Number(n), 0) === marks) ? marks : null;
}

/** Marks split like [5+5] right after a question: small models often report only one of them. */
export function splitMarks(paper: string, question: string): number | null {
  const tail = wordsOf(question).slice(-3).map((w) => w.replace(/[^\p{L}\p{N}]/gu, "")).join("[^\\p{L}\\p{N}]+(?:\\p{L}{1,2}[^\\p{L}\\p{N}]+)*");
  if (!tail) return null;
  const m = paper.match(new RegExp(`${tail}[^\\p{L}\\p{N}]*?[([]\\s*(\\d+(?:\\s*\\+\\s*\\d+)+)`, "iu"));
  return m ? m[1].split("+").reduce((a, n) => a + Number(n), 0) : null;
}

/** "2(a)" and "2 b" both belong to question 2. */
const mainNumber = (n: string) => n.match(/\d+/)?.[0] ?? n;

async function readPaper(cfg: ProviderConfig, chunks: ChunkRow[]): Promise<Omit<PaperQuestion, "topic">[]> {
  const out: Omit<PaperQuestion, "topic">[] = [];
  const seen = new Set<string>();
  for (const win of windows(chunks, 6000)) {
    const text = win.map((c) => c.text).join("\n\n");
    const { questions } = await chatJson(
      cfg,
      [
        {
          role: "system",
          content: `Copy every question out of this past exam paper. Give each part the paper letters or numbers its own entry, such as 2(a) and 2(b), and never split a question the paper does not. Copy any shared statement into each part so it makes sense alone. Include questions offered as a choice ("OR").
Copy the wording from the paper; do not answer, reword or add questions. Leave out headings and instructions.
"marks" is what the paper prints for that question or part. If it only says that every question carries the same marks, use that. Otherwise null.`,
        },
        { role: "user", content: text },
      ],
      PaperOut,
      { temperature: 0 },
    );
    for (const q of questions) {
      const from = findInPaper(win, q.text);
      const key = normalizeForMatch(q.text);
      if (!from || seen.has(key)) continue;
      seen.add(key);
      // On a question with parts, (7+7) is the parts' marks, which are listed one by one.
      const whole = questions.filter((o) => mainNumber(o.number) === mainNumber(q.number)).length === 1;
      const marks = (whole && splitMarks(text, q.text)) || printedMarks(text, q.marks);
      out.push({ number: q.number.trim(), text: q.text.trim(), marks, locator: from.locator });
    }
  }
  return out;
}

/** Name topics across all the papers at once, so the same topic gets the same name in each. */
async function sortIntoTopics(cfg: ProviderConfig, questions: string[]): Promise<string[]> {
  const placed = questions.map(() => OTHER);
  const names = new Map<string, string>();
  for (let at = 0; at < questions.length; at += MAX_PER_SORT) {
    const part = questions.slice(at, at + MAX_PER_SORT);
    const { items } = await chatJson(
      cfg,
      [
        {
          role: "system",
          content: `Sort these exam questions by the syllabus topic each one tests: the main method or idea needed to answer it.
First list the topics. Use topics the size of a textbook chapter section: usually 6 to 12 for a whole subject. Variants of one idea belong together: the same method on a different circuit, component or set of parameters is not a new topic. Every question needs a topic that really fits, even if it is the only one there.
Then go through the questions in order and give each one its topic.${
            names.size ? `\nTopics so far, reuse them where they fit:\n${[...names.values()].map((n) => `- ${n}`).join("\n")}` : ""
          }`,
        },
        { role: "user", content: part.map((t, i) => `${i + 1}. ${t.slice(0, 400)}`).join("\n") },
      ],
      TopicsOut,
      { temperature: 0 },
    );
    for (const { item, topic } of items) {
      const key = topicKey(topic);
      if (!key || item < 1 || item > part.length) continue;
      if (!names.has(key)) names.set(key, topic.trim());
      placed[at + item - 1] = names.get(key)!;
    }
  }
  return placed;
}

/**
 * Which map topic each of the student's flashcard topics belongs to, so the map
 * can say how well it is known. Asked separately: seen together with the
 * questions, flashcard names pull questions into the wrong topic.
 */
async function placeCardTopics(cfg: ProviderConfig, cardTopics: string[], topics: string[]): Promise<Record<string, string>> {
  const names = new Map(topics.map((t) => [topicKey(t), t]));
  const left = cardTopics.filter((t) => !names.has(topicKey(t)));
  if (left.length === 0 || names.size === 0) return {};
  const { items } = await chatJson(
    cfg,
    [
      {
        role: "system",
        content: `Exam topics:\n${topics.map((t) => `- ${t}`).join("\n")}\n\nA student has flashcards on the subjects below. For each, give the exam topic those flashcards are about, word for word, or "none" if they are about something else.`,
      },
      { role: "user", content: left.map((t, i) => `${i + 1}. ${t}`).join("\n") },
    ],
    PlacedOut,
    { temperature: 0 },
  );
  const out: Record<string, string> = {};
  for (const { item, topic } of items) {
    const name = names.get(topicKey(topic));
    if (name && left[item - 1]) out[topicKey(left[item - 1])] = name;
  }
  return out;
}

export async function generateExamMap(db: DatabaseSync, cfg: ProviderConfig, setId: string, progress: (m: string) => void = () => {}): Promise<ExamMap> {
  const sources = listSources(db, setId).filter((s) => s.is_paper);
  if (sources.length === 0) throw new Error("Mark at least one source as a past paper first.");
  const before = new Map((getArtifact<ExamMap>(db, setId, "exammap")?.papers ?? []).map((p) => [p.sourceId, p]));
  const papers: MappedPaper[] = [];
  for (const [i, s] of sources.entries()) {
    // A paper that has been read once does not change.
    const had = before.get(s.id);
    if (had?.questions.length) {
      papers.push(had);
      continue;
    }
    progress(`Reading ${s.name} (${i + 1} of ${sources.length})…`);
    const questions = await readPaper(cfg, sourceChunks(db, s.id));
    papers.push({ sourceId: s.id, name: s.name, questions: questions.map((q) => ({ ...q, topic: OTHER })) });
  }
  const all = papers.flatMap((p) => p.questions);
  if (all.length === 0) throw new Error("No questions found in these papers. If they are scans, check that the text was read properly.");
  progress(`Sorting ${all.length} questions into topics…`);
  const known = topicStats(listCards(db, setId, "active")).map((t) => t.topic).filter((t) => t !== "General" && t !== "missed").slice(0, 30);
  const sorted = await sortIntoTopics(cfg, all.map((q) => q.text));
  const topics = all.map((q, i) => (q.moved ? q.topic : sorted[i]));
  const cardTopics = await placeCardTopics(cfg, known, [...new Set(topics)].filter((t) => t !== OTHER));
  let n = 0;
  const map: ExamMap = { generatedAt: new Date().toISOString(), papers: papers.map((p) => ({ ...p, questions: p.questions.map((q) => ({ ...q, topic: topics[n++] })) })), cardTopics };
  saveArtifact(db, setId, "exammap", map);
  return map;
}

/** Move one question to another topic. False when there is no such question. */
export function moveQuestion(db: DatabaseSync, setId: string, to: { sourceId: string; index: number; topic: string }): boolean {
  const map = getArtifact<ExamMap>(db, setId, "exammap");
  const q = map?.papers.find((p) => p.sourceId === to.sourceId)?.questions[to.index];
  if (!map || !q) return false;
  q.topic = to.topic;
  q.moved = true;
  saveArtifact(db, setId, "exammap", map);
  return true;
}

/** The saved map as it stands now: removed or unmarked papers drop out, and card progress is current. */
export function examMapFor(db: DatabaseSync, setId: string): { rows: MapRow[]; cardTopics: Record<string, string>; papers: { name: string; questions: number }[]; unread: string[] } {
  const sources = listSources(db, setId).filter((s) => s.is_paper);
  const saved = getArtifact<ExamMap>(db, setId, "exammap");
  const mine = (saved?.papers ?? []).filter((p) => sources.some((s) => s.id === p.sourceId));
  return {
    rows: mine.length ? mapRows(mine, topicStats(listCards(db, setId, "active")), saved?.cardTopics) : [],
    cardTopics: saved?.cardTopics ?? {},
    papers: mine.map((p) => ({ name: p.name, questions: p.questions.length })),
    unread: sources.filter((s) => !mine.some((p) => p.sourceId === s.id)).map((s) => s.name),
  };
}
