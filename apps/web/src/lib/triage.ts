import type { PlanDay, TopicStat } from "./exam";
import { OTHER, topicKey } from "./exam-map";

/**
 * Backlog triage: with only so many hours before the exam, which topics to
 * clear properly, which to skim and which to leave. Marks to gain per hour
 * decide, so it is arithmetic the student can check, not an opinion.
 */

export type Verdict = "clear" | "skim" | "skip" | "known";

export interface TriageRow {
  topic: string;
  /** Share of past-paper marks, or null without an exam map. */
  share: number | null;
  minutes: number;
  verdict: Verdict;
}

export interface Triage {
  rows: TriageRow[];
  /** Study time before the exam, after reviews and mock papers. */
  minutes: number;
  mapped: boolean;
}

/** From scratch, a topic takes about this long to be able to answer questions on it. */
const FROM_SCRATCH = 75;
const SKIM = 15;

const left = (t: TopicStat) => (t.cards === 0 ? 1 : t.weak / t.cards);
const known = (t: TopicStat) => t.cards >= 3 && left(t) <= 0.2;

function minutesFor(t: TopicStat): number {
  return t.cards === 0 ? (t.minutes ?? FROM_SCRATCH) : Math.round((20 + 40 * left(t)) / 5) * 5;
}

/** Time for learning between now and the exam: not the last day, mock days or daily reviews. */
export function studyMinutes(plan: PlanDay[], perDay: number): number {
  return plan
    .filter((d) => d.daysLeft >= 2 && !d.tasks.some((t) => t.kind === "mock"))
    .reduce((sum, d) => sum + Math.max(0, perDay - d.tasks.filter((t) => t.kind === "review" || t.kind === "debrief").reduce((a, t) => a + t.minutes, 0)), 0);
}

export function triage(topics: TopicStat[], minutes: number, knownTopics: string[] = []): Triage {
  const said = new Set(knownTopics.map(topicKey));
  const mapped = topics.some((t) => t.share !== undefined);
  const real = topics.filter((t) => t.topic !== "General" && t.topic !== OTHER && t.topic !== "missed");
  const worth = (t: TopicStat) => ((mapped ? Math.max(t.share ?? 0, 0.005) : 1) * left(t)) / minutesFor(t);
  let time = minutes;
  const rows = real
    .map((t) => ({ t, done: said.has(topicKey(t.topic)) || known(t) }))
    .sort((a, b) => Number(a.done) - Number(b.done) || worth(b.t) - worth(a.t))
    .map(({ t, done }): TriageRow => {
      const need = minutesFor(t);
      const row = (verdict: Verdict, m: number) => {
        time -= m;
        return { topic: t.topic, share: mapped ? (t.share ?? 0) : null, minutes: m, verdict };
      };
      if (done) return row("known", 0);
      if (need <= time) return row("clear", need);
      return SKIM <= time ? row("skim", SKIM) : row("skip", 0);
    });
  return { rows, minutes, mapped };
}

/** Topics the daily plan should spend time on when it follows the triage. */
export function keepForPlan(topics: TopicStat[], t: Triage): TopicStat[] {
  const drop = new Set(t.rows.filter((r) => r.verdict === "skip" || r.verdict === "known").map((r) => topicKey(r.topic)));
  const kept = topics.filter((x) => !drop.has(topicKey(x.topic)));
  return kept.length ? kept : topics;
}
