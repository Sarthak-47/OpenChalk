import type { DatabaseSync } from "node:sqlite";
import { listCards, type CardRow } from "./cards";
import { allChunks, getArtifact, listSources, saveArtifact } from "./db";
import type { TopicStat } from "./exam";
import { readSyllabus, type Unit } from "./syllabus-text";

/** The course's own list of topics, next to what the student has on each and how well it is known. */

export interface Syllabus {
  units: Unit[];
  /** Topics the student ticked as known, as written. */
  done: string[];
}

/** none: nothing in the material. material: there, no cards yet. */
export type TopicState = "none" | "material" | "learning" | "known";

export interface TopicRow {
  topic: string;
  state: TopicState;
  ticked: boolean;
  /** Where it is in the material. */
  at: { source: string; locator: string } | null;
  cards: number;
  known: number;
}
export interface UnitRows {
  title: string;
  hours?: number;
  topics: TopicRow[];
}

const COMMON = new Set("a an the of and or in on for to with by from its their using use as at into between under over via introduction basic basics concept concepts principle principles type types general simple various different application applications overview study definition definitions related important theory method methods technique techniques problem problems example examples".split(" "));
const stem = (w: string) => (w.length > 4 ? w.replace(/(?:ations?|ings?|ies|ied|es|ed|s|y|ic|al)$/, "") : w.length === 4 ? w.replace(/s$/, "") : w);
const stems = (text: string): string[] => (text.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/['’]s?\b/g, "").match(/[\p{L}\p{N}]+/gu) ?? []).map((w) => (COMMON.has(w) ? "" : stem(w))).filter(Boolean);

/** Whether a text is about a topic: it has the words that name it. All of them for a short name, most for a long one. */
export function about(topic: string): (words: { has(word: string): boolean }) => number {
  const names = [...new Set(stems(topic))];
  const keys = names.length ? names : topic.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  const need = keys.length <= 2 ? 1 : 0.66;
  return (words) => {
    const hit = keys.filter((k) => words.has(k)).length / Math.max(1, keys.length);
    return hit >= need ? hit : 0;
  };
}

type Places = Map<string, TopicRow["at"]>;
/** Comparing a whole book with every topic is too slow for each page view, and changes only with the material. */
const remembered = new WeakMap<DatabaseSync, Map<string, { of: string; places: Places }>>();

function placesIn(db: DatabaseSync, setId: string, topics: string[]): Places {
  const sources = listSources(db, setId);
  const of = JSON.stringify([topics, sources.map((s) => [s.id, s.is_paper])]);
  const mine = remembered.get(db) ?? new Map<string, { of: string; places: Places }>();
  remembered.set(db, mine);
  const had = mine.get(setId);
  if (had?.of === of) return had.places;
  // A past paper asks, it does not explain.
  const papers = new Set(sources.filter((s) => s.is_paper).map((s) => s.id));
  const tests = topics.map((t) => [t, about(t), stems(t)] as const);
  const best = new Map<string, { score: number; at: NonNullable<TopicRow["at"]> }>();
  for (const c of allChunks(db, setId)) {
    if (papers.has(c.source_id)) continue;
    const words = new Map<string, number>();
    for (const w of stems(c.text)) words.set(w, (words.get(w) ?? 0) + 1);
    // Of two passages with the same words, the one that keeps coming back to them explains the topic.
    const hits = tests.map(([t, test, names]) => [t, test(words) && test(words) + Math.min(99, names.reduce((n, w) => n + (words.get(w) ?? 0), 0)) / 1000] as const).filter(([, s]) => s > 0);
    // A passage naming a third of the course is a list of contents, or the syllabus itself.
    if (hits.length >= Math.max(6, topics.length / 3)) continue;
    for (const [t, score] of hits) if (score > (best.get(t)?.score ?? 0)) best.set(t, { score, at: { source: c.source_name ?? "", locator: c.locator } });
  }
  const places: Places = new Map([...best].map(([t, b]) => [t, b.at]));
  mine.set(setId, { of, places });
  return places;
}

export function syllabusFor(db: DatabaseSync, setId: string, cards: CardRow[] = listCards(db, setId, "active")): UnitRows[] {
  const s = getArtifact<Syllabus>(db, setId, "syllabus");
  if (!s) return [];
  const places = placesIn(db, setId, s.units.flatMap((u) => u.topics));
  const done = new Set(s.done);
  const deck = cards.map((c) => ({ words: new Set(stems(`${c.tag ?? ""} ${c.front} ${c.back}`)), ok: c.mastery === "familiar" || c.mastery === "mastered" }));
  return s.units.map((u) => ({
    title: u.title,
    hours: u.hours,
    topics: u.topics.map((topic): TopicRow => {
      const test = about(topic);
      const own = deck.filter((c) => test(c.words) > 0);
      const known = own.filter((c) => c.ok).length;
      const at = places.get(topic) ?? null;
      const ticked = done.has(topic);
      const state: TopicState = ticked || (own.length > 0 && known / own.length >= 0.8) ? "known" : own.length ? "learning" : at ? "material" : "none";
      return { topic, state, ticked, at, cards: own.length, known };
    }),
  }));
}

export function saveSyllabus(db: DatabaseSync, setId: string, text: string): Syllabus {
  const units = readSyllabus(text);
  if (!units.length) throw new Error("No topics found. Write them one on a line, or between commas.");
  const before = getArtifact<Syllabus>(db, setId, "syllabus");
  const all = new Set(units.flatMap((u) => u.topics));
  const s: Syllabus = { units, done: (before?.done ?? []).filter((t) => all.has(t)) };
  saveArtifact(db, setId, "syllabus", s);
  return s;
}

export function tickTopic(db: DatabaseSync, setId: string, topic: string, known: boolean): boolean {
  const s = getArtifact<Syllabus>(db, setId, "syllabus");
  if (!s?.units.some((u) => u.topics.includes(topic))) return false;
  const done = s.done.filter((t) => t !== topic);
  saveArtifact(db, setId, "syllabus", { ...s, done: known ? [...done, topic] : done } satisfies Syllabus);
  return true;
}

/** Topics of the course that are in the material but have not been started, for the daily plan. In the order they are taught. */
export function withSyllabus(topics: TopicStat[], rows: UnitRows[]): TopicStat[] {
  const fresh = rows.flatMap((u) => u.topics).filter((t) => t.state === "material").map((t): TopicStat => ({ topic: t.topic, cards: 0, weak: 0, minutes: 30 }));
  return fresh.length ? [...fresh, ...topics] : topics;
}
