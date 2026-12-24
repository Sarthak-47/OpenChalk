import type { TopicStat } from "./exam";

/**
 * Exam map: which topics past papers ask about, how many marks they carry and
 * how well you know them. The model reads the questions; everything here is
 * arithmetic on them.
 */

export interface PaperQuestion {
  /** As printed, e.g. "3(b)". */
  number: string;
  text: string;
  /** Null when the paper does not print marks for it. */
  marks: number | null;
  locator: string;
  topic: string;
  /** The student chose this topic; sorting again leaves it alone. */
  moved?: boolean;
}

export interface MappedPaper {
  sourceId: string;
  name: string;
  questions: PaperQuestion[];
}

export interface ExamMap {
  generatedAt: string;
  papers: MappedPaper[];
  /** Which map topic each flashcard topic belongs to, by topicKey. */
  cardTopics?: Record<string, string>;
}

export interface MapRow {
  topic: string;
  /** Share of the marks on offer, averaged over the papers, 0 to 1. */
  share: number;
  /** How many of the papers ask about it. */
  papers: number;
  cards: number;
  /** Cards not solid yet. */
  weak: number;
  questions: (PaperQuestion & { paper: string; sourceId: string; index: number })[];
}

const GENERIC = new Set(["a", "an", "and", "the", "of", "in", "for", "to", "on", "by", "with", "law", "theorem", "method", "analysis", "problem", "principle", "concept", "basic"]);

/** The words that identify a topic: "Thévenin's Theorem" and "Thevenin theorem" match. */
export function topicKey(topic: string): string {
  const words = topic
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/['’]s?\b/g, "")
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .map((w) => (w.length > 3 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w));
  const telling = words.filter((w) => !GENERIC.has(w));
  return [...new Set(telling.length ? telling : words)].sort().join(" ");
}

/** Does this read like a question paper? Only a first guess: the student can change it. */
export function looksLikePaper(name: string, text: string): boolean {
  if (/question[\s_-]*paper|previous[\s_-]*year|past[\s_-]*paper|\bpyqs?\b|(mid|end)[\s_-]*sem(ester)?[\s_-]*(exam|paper|20\d\d)/i.test(name)) return true;
  const head = text.slice(0, 1500);
  const signs = [
    /max(imum|\.)?\s*marks|total\s*marks|full\s*marks/i,
    /time\s*(allowed)?\s*[:\-–]?\s*(\d|one|two|three)[\d.½ ]*\s*(hours?|hrs?|h\b|minutes|min)/i,
    /(answer|attempt)\s+(any|all)\b/i,
    /all questions (are compulsory|carry)/i,
    /\bsemester\b.*\bexamination\b|\bexamination\b.*\b(19|20)\d\d\b/i,
  ];
  return signs.filter((s) => s.test(head)).length >= 2;
}

/** Marks per question of one paper. Unprinted marks count as an average question. */
function weights(p: MappedPaper): number[] {
  const printed = p.questions.flatMap((q) => (q.marks === null ? [] : [q.marks]));
  const usual = printed.length ? printed.reduce((a, b) => a + b, 0) / printed.length : 1;
  return p.questions.map((q) => q.marks ?? usual);
}

/** The map topic a flashcard topic counts towards: the same name, or where the model placed it. */
function cardKey(topic: string, onMap: { has(key: string): boolean }, placed: Record<string, string>): string {
  const key = topicKey(topic);
  return onMap.has(key) ? key : topicKey(placed[key] ?? topic);
}

/** Topics, the one with most marks first. Each paper counts equally, however long it is. */
export function mapRows(papers: MappedPaper[], stats: TopicStat[], cardTopics: Record<string, string> = {}): MapRow[] {
  const used = papers.filter((p) => p.questions.length > 0);
  const by = new Map<string, MapRow & { seen: Set<string> }>();
  for (const p of used) {
    const w = weights(p);
    const total = w.reduce((a, b) => a + b, 0) || 1;
    p.questions.forEach((q, i) => {
      const key = topicKey(q.topic);
      const row = by.get(key) ?? { topic: q.topic, share: 0, papers: 0, cards: 0, weak: 0, questions: [], seen: new Set<string>() };
      row.share += w[i] / total / used.length;
      row.seen.add(p.sourceId);
      row.questions.push({ ...q, paper: p.name, sourceId: p.sourceId, index: i });
      by.set(key, row);
    });
  }
  for (const s of stats) {
    const row = by.get(cardKey(s.topic, by, cardTopics));
    if (!row) continue;
    row.cards += s.cards;
    row.weak += s.weak;
  }
  return [...by.values()].map(({ seen, ...r }) => ({ ...r, papers: seen.size })).sort((a, b) => b.share - a.share || b.papers - a.papers);
}

/** Marks you stand to gain: a topic's share, less what you already know of it. */
export function gain(r: Pick<MapRow, "share" | "cards" | "weak">): number {
  return r.share * (r.cards === 0 ? 1 : r.weak / r.cards);
}

/** Card topics with their weight in past papers, plus topics the papers ask about that have no cards yet. */
export function weightTopics(stats: TopicStat[], rows: MapRow[], cardTopics: Record<string, string> = {}): TopicStat[] {
  if (rows.length === 0) return stats;
  const onMap = new Map(rows.filter((r) => r.topic !== OTHER).map((r) => [topicKey(r.topic), r]));
  // "Critical radius" and "Critical radius of insulation" are one topic on the map, so one line here.
  const by = new Map<string, TopicStat>();
  for (const s of stats) {
    const key = cardKey(s.topic, onMap, cardTopics);
    const row = onMap.get(key);
    const had = by.get(key);
    if (had) Object.assign(had, { cards: had.cards + s.cards, weak: had.weak + s.weak });
    else by.set(key, { ...s, topic: row?.topic ?? s.topic, share: row?.share ?? 0 });
  }
  return [...by.values(), ...[...onMap].filter(([key]) => !by.has(key)).map(([, r]) => ({ topic: r.topic, cards: 0, weak: 0, share: r.share }))];
}

/** Questions the model could not place. */
export const OTHER = "Other questions";
