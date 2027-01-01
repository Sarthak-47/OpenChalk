import type { CardRow } from "./cards";
import { topicKey } from "./exam-map";

/**
 * Exam prep: a day-by-day plan up to the exam, worked out from what is due,
 * what is still new, and which topics are weakest. Deterministic, so it is
 * instant and the same every time you look; no model call.
 */

export interface ExamInfo {
  /** Exam day, YYYY-MM-DD (local). */
  date: string;
  minutesPerDay: number;
  /** The day this plan was first made, so mocks keep their place as it is made again each day. */
  startedOn?: string;
  /** Length of a mock paper, minutes. */
  mockMinutes: number;
  /** Short of time: leave out topics not worth it, and those the student says they know. */
  triage?: { follow: boolean; known: string[] };
}

export interface TopicStat {
  topic: string;
  cards: number;
  /** Cards still new or being learned. */
  weak: number;
  /** Share of the marks in past papers, 0 to 1. Only set once there is an exam map. */
  share?: number;
  /** How long it takes from nothing, when that is known to be less than a whole chapter. */
  minutes?: number;
}

export type TaskKind = "review" | "new" | "quiz" | "solve" | "tutor" | "test" | "mock" | "debrief" | "formulas" | "notes" | "podcast" | "rest" | "setup" | "pick";

export interface PlanTask {
  kind: TaskKind;
  title: string;
  minutes: number;
  /** Path under the study set, e.g. "/cards". */
  tab: string;
  topic?: string;
}

export interface PlanDay {
  date: string;
  daysLeft: number;
  label: string;
  tasks: PlanTask[];
  minutes: number;
}

export const MAX_PLAN_DAYS = 60;
const SECONDS_PER_REVIEW = 25;
const MINUTES_PER_NEW_CARD = 1;

export function isoDay(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function parseDay(s: string): Date {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, m - 1, d);
}

export function daysUntil(exam: string, today: Date): number {
  const a = parseDay(isoDay(today));
  return Math.round((parseDay(exam).getTime() - a.getTime()) / 86_400_000);
}

/** Cards per topic, the topic with most left to learn first. Capitals, plurals and "theorem" do not make a new topic. */
export function topicStats(cards: Pick<CardRow, "tag" | "mastery">[]): TopicStat[] {
  const by = new Map<string, TopicStat>();
  for (const c of cards) {
    const topic = c.tag?.trim() || "General";
    const key = topicKey(topic) || topic.toLowerCase();
    const s = by.get(key) ?? { topic, cards: 0, weak: 0 };
    s.cards++;
    if (c.mastery === "unfamiliar" || c.mastery === "learning") s.weak++;
    by.set(key, s);
  }
  return [...by.values()].sort((a, b) => b.weak - a.weak || a.cards - b.cards);
}

/** How much a topic deserves today: its marks in past papers, less what is already known. */
function worth(t: TopicStat): number {
  // Topics the papers never asked about still get a little time.
  return Math.max(t.share ?? 0, 0.02) * (t.cards === 0 ? 1 : Math.max(0.1, t.weak / t.cards));
}

/** Topics in the order to study them: most marks to gain first, or weakest first without past papers. Those at the top come up twice as often. */
function focusRotation(topics: TopicStat[]): string[] {
  const mapped = topics.some((t) => t.share !== undefined);
  const named = topics.filter((t) => t.topic !== "General" || topics.length === 1);
  if (mapped) named.sort((a, b) => worth(b) - worth(a));
  const average = named.reduce((n, t) => n + worth(t), 0) / Math.max(1, named.length);
  const out: string[] = [];
  for (const t of named) {
    out.push(t.topic);
    if (mapped ? worth(t) > average : t.cards > 0 && t.weak / t.cards > 0.5) out.push(t.topic);
  }
  // Spread repeats apart: weak, other, weak, other…
  const half = Math.ceil(out.length / 2);
  const spread: string[] = [];
  for (let i = 0; i < half; i++) {
    spread.push(out[i]);
    if (out[i + half]) spread.push(out[i + half]);
  }
  return spread;
}

function dayLabel(daysLeft: number, date: Date, today: Date): string {
  if (daysLeft === 0) return "Exam day";
  const offset = daysUntil(isoDay(date), today);
  const name = offset === 0 ? "Today" : offset === 1 ? "Tomorrow" : date.toLocaleDateString("en", { weekday: "long", day: "numeric", month: "short" });
  return `${name} · ${daysLeft} day${daysLeft === 1 ? "" : "s"} to go`;
}

const reviewTask = (n: number): PlanTask => ({ kind: "review", title: `Review ${n} due flashcard${n === 1 ? "" : "s"}`, minutes: Math.max(2, Math.ceil((n * SECONDS_PER_REVIEW) / 60)), tab: "/cards" });
const learnTask = (n: number): PlanTask => ({ kind: "new", title: `Learn ${n} new flashcard${n === 1 ? "" : "s"}`, minutes: n * MINUTES_PER_NEW_CARD, tab: "/cards" });
const solveTask = (topic?: string): PlanTask => ({ kind: "solve", title: `Work two problems${topic ? ` on ${topic}` : ""} in Solve`, minutes: 25, tab: "/solve", topic });
const tutorTask = (topic?: string): PlanTask => ({ kind: "tutor", title: topic ? `${topic[0].toUpperCase()}${topic.slice(1)} with the live tutor` : "A lesson with the live tutor", minutes: 15, tab: "/live", topic });

export interface PlanInput {
  today: Date;
  /** Cards due on each upcoming day, index 0 = today (anything overdue counts today). */
  duePerDay: number[];
  newCards: number;
  topics: TopicStat[];
  hasFormulas: boolean;
  /** A mock paper was already taken. */
  hadMock?: boolean;
}

export function buildPlan(info: ExamInfo, input: PlanInput): PlanDay[] {
  const total = daysUntil(info.date, input.today);
  if (total < 0) return [];
  const span = Math.min(total, MAX_PLAN_DAYS);
  const rotation = focusRotation(input.topics);
  const mockDays = new Set<number>();
  // Counted from the exam, not from today: the plan is made again every day
  // and a mock has to stay where it was.
  const start = Math.max(total, info.startedOn ? daysUntil(info.date, parseDay(info.startedOn)) : total);
  for (const d of start > 14 ? [14, 7, 3] : start > 7 ? [7, 3] : start > 3 ? [3] : start >= 2 ? [2] : []) mockDays.add(d);
  // New cards are learned before the last two days and not on mock days, spread evenly.
  let learningDays = 0;
  for (let d = 0; d <= span; d++) if (total - d >= 2 && !mockDays.has(total - d)) learningDays++;
  learningDays = Math.max(1, learningDays);
  const newPerDay = Math.ceil(input.newCards / learningDays);
  let newLeft = input.newCards;
  // Starts at a different topic each day, for the same reason.
  let focus = start - total;

  const days: PlanDay[] = [];
  for (let d = 0; d <= span; d++) {
    const date = new Date(input.today.getFullYear(), input.today.getMonth(), input.today.getDate() + d);
    const left = total - d;
    const tasks: PlanTask[] = [];
    const due = input.duePerDay[d] ?? 0;

    if (left === 0) {
      tasks.push({ kind: "formulas", title: "Read the formula sheet once, calmly", minutes: 10, tab: "/formulas" });
      tasks.push({ kind: "rest", title: "No new material today. Eat, check your kit, arrive early.", minutes: 0, tab: "" });
    } else if (left === 1) {
      if (mockDays.has(2) && (d > 0 || input.hadMock)) tasks.push({ kind: "debrief", title: "Go over yesterday's mock: redo the questions where you lost marks", minutes: 20, tab: "/tutor" });
      if (due > 0) tasks.push(reviewTask(due));
      if (input.hasFormulas) tasks.push({ kind: "formulas", title: "Go through the formula sheet: say when each one applies", minutes: 15, tab: "/formulas" });
      tasks.push({ kind: "quiz", title: "One short quiz to warm up, then stop", minutes: 10, tab: "/quiz" });
      tasks.push({ kind: "rest", title: "Sleep properly tonight: it fixes memories in place", minutes: 0, tab: "" });
    } else {
      if (due > 0) tasks.push(reviewTask(due));
      if (mockDays.has(left)) {
        tasks.push({ kind: "mock", title: `Sit a ${info.mockMinutes}-minute mock exam, timed, no notes`, minutes: info.mockMinutes, tab: "/exam" });
      } else {
        if (mockDays.has(left + 1) && (d > 0 || input.hadMock)) {
          tasks.push({ kind: "debrief", title: "Go over yesterday's mock: redo every question where you lost marks, with the tutor", minutes: 30, tab: "/tutor" });
        }
        const learn = Math.min(newPerDay, newLeft);
        if (learn > 0) {
          tasks.push(learnTask(learn));
          newLeft -= learn;
        }
        const topic = rotation.length ? rotation[focus++ % rotation.length] : undefined;
        const on = topic ? ` on ${topic}` : "";
        tasks.push({ kind: "quiz", title: `Quiz yourself${on}`, minutes: 10, tab: "/quiz", topic });
        tasks.push(
          // By days left, not by position: the plan is rebuilt daily, and today must not always get the same task.
          left % 2 === 0
            ? solveTask(topic)
            : tutorTask(topic),
        );
        if (left % 4 === 0) {
          tasks.push({ kind: "test", title: "Written test practice, graded against a marking scheme", minutes: 30, tab: "/test" });
        }
      }
    }
    days.push({ date: isoDay(date), daysLeft: left, label: dayLabel(left, date, input.today), tasks: fit(tasks, info.minutesPerDay), minutes: 0 });
  }
  for (const day of days) day.minutes = day.tasks.reduce((a, t) => a + t.minutes, 0);
  return days;
}

/** A day's work for a subject with no exam date yet: reviews, a few new cards, then the weakest topic. */
export function everydayTasks({ today, due, newCards, topics }: { today: Date; due: number; newCards: number; topics: TopicStat[] }): PlanTask[] {
  const topic = focusRotation(topics)[0];
  const on = topic ? ` on ${topic}` : "";
  const learn = Math.min(10, newCards);
  const tasks: PlanTask[] = [];
  if (due > 0) tasks.push(reviewTask(due));
  if (learn > 0) tasks.push(learnTask(learn));
  tasks.push(today.getDate() % 2 ? tutorTask(topic) : solveTask(topic));
  tasks.push({ kind: "quiz", title: `Quiz yourself${on}`, minutes: 10, tab: "/quiz", topic });
  return tasks;
}

/** Drop optional tasks from the end until the day fits; reviews, mocks and rest always stay. */
function fit(tasks: PlanTask[], budget: number): PlanTask[] {
  const keep = (t: PlanTask) => t.kind === "review" || t.kind === "mock" || t.kind === "rest" || t.kind === "debrief";
  const out = [...tasks];
  let used = out.reduce((a, t) => a + t.minutes, 0);
  for (let i = out.length - 1; i >= 0 && used > budget; i--) {
    if (keep(out[i]) || out.filter((t) => !keep(t)).length <= 1) continue;
    used -= out[i].minutes;
    out.splice(i, 1);
  }
  return out;
}

/** Cards due per day for the next `days` days, from their current schedule. */
export function duePerDay(cards: Pick<CardRow, "due">[], today: Date, days: number): number[] {
  const out = new Array(days + 1).fill(0);
  for (const c of cards) {
    const d = Math.max(0, daysUntil(isoDay(new Date(c.due)), today));
    if (d <= days) out[d]++;
  }
  return out;
}

/** Questions in a mock paper of this length: about one per 15 minutes. */
export function mockQuestionCount(minutes: number): number {
  return Math.max(2, Math.min(10, Math.round(minutes / 15)));
}
