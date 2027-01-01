import type { DatabaseSync } from "node:sqlite";
import { dueCards, listCards, type CardRow } from "./cards";
import { picturesIn } from "./pictures";
import { getArtifact, listSources, type StudySet } from "./db";
import { buildPlan, daysUntil, duePerDay, everydayTasks, isoDay, MAX_PLAN_DAYS, topicStats, type ExamInfo, type PlanDay, type PlanTask, type TopicStat } from "./exam";
import { weightTopics } from "./exam-map";
import type { Formula } from "./generate";
import { keepForPlan, studyMinutes, triage, type Triage } from "./triage";
import { examMapFor } from "./papers";
import { syllabusFor, withSyllabus } from "./syllabus";

/** What to do today, for one study set and across all of them. */

export interface SetToday {
  id: string;
  title: string;
  subject: string | null;
  /** Local day, YYYY-MM-DD. */
  date: string;
  examDate: string | null;
  /** Null without an exam date, or once it has passed. */
  daysLeft: number | null;
  tasks: PlanTask[];
  /** The six days after today, up to the exam. Empty without an exam date. */
  next: { date: string; minutes: number; mock: boolean }[];
  topics: TopicStat[];
  /** Cards to review today, and cards never seen. */
  due: number;
  newCards: number;
  hasSources: boolean;
}

function mapWeighted(db: DatabaseSync, setId: string, topics: TopicStat[], cards: CardRow[]): TopicStat[] {
  const { rows, cardTopics } = examMapFor(db, setId);
  return weightTopics(withSyllabus(topics, syllabusFor(db, setId, cards)), rows, cardTopics);
}

/** The exam info and the day-by-day plan, or an empty plan when no date is set. */
export function planFor(db: DatabaseSync, setId: string, today = new Date()): { info: ExamInfo | null; plan: PlanDay[]; triage: Triage | null } {
  const info = getArtifact<ExamInfo>(db, setId, "exam");
  if (!info) return { info, plan: [], triage: null };
  const cards = listCards(db, setId, "active");
  const input = {
    today,
    duePerDay: duePerDay(cards.filter((c) => c.mastery !== "unfamiliar"), today, MAX_PLAN_DAYS),
    newCards: cards.filter((c) => c.mastery === "unfamiliar").length,
    topics: mapWeighted(db, setId, topicStats(cards), cards),
    hasFormulas: Boolean(getArtifact(db, setId, "formulas")),
    hadMock: Boolean(getArtifact(db, setId, "mock")),
  };
  const plan = buildPlan(info, input);
  const t = triage(input.topics, studyMinutes(plan, info.minutesPerDay), info.triage?.known);
  return { info, triage: t, plan: info.triage?.follow ? buildPlan(info, { ...input, topics: keepForPlan(input.topics, t) }) : plan };
}

export function todayFor(db: DatabaseSync, set: StudySet, today = new Date()): SetToday {
  const { info, plan } = planFor(db, set.id, today);
  const cards = listCards(db, set.id, "active");
  const topics = topicStats(cards);
  const hasSources = listSources(db, set.id).length > 0;
  const left = info ? daysUntil(info.date, today) : -1;

  // Counted as in the plan: reviews only, for the whole day.
  const learned = cards.filter((c) => c.mastery !== "unfamiliar");
  const due = duePerDay(learned, today, 0)[0];
  const newCards = cards.length - learned.length;

  let tasks: PlanTask[];
  if (!hasSources && cards.length === 0) tasks = [{ kind: "setup", title: "Add your notes, slides or a past paper", minutes: 5, tab: "/sources" }];
  else {
    tasks = plan[0]?.tasks ?? everydayTasks({ today, due, newCards, topics: mapWeighted(db, set.id, topics, cards) });
    if (cards.length === 0) tasks = [{ kind: "pick", title: "Choose your first flashcards", minutes: 10, tab: "/cards" }, ...tasks];
  }
  return {
    id: set.id,
    title: set.title,
    subject: set.subject,
    date: isoDay(today),
    examDate: left >= 0 ? info!.date : null,
    daysLeft: left >= 0 ? left : null,
    tasks,
    next: plan.slice(1, 7).map((d) => ({ date: d.date, minutes: d.minutes, mock: d.tasks.some((t) => t.kind === "mock") })),
    topics,
    due,
    newCards,
    hasSources,
  };
}

/** Nearest exam first; subjects without a date keep their order after them. */
export function byUrgency(sets: SetToday[]): SetToday[] {
  return [...sets].sort((a, b) => (a.daysLeft ?? Infinity) - (b.daysLeft ?? Infinity) || 0);
}

/** One day's list across subjects: the most urgent in full, then the first task or two of the others. */
export function homeTasks(sets: SetToday[]): { set: SetToday; task: PlanTask }[] {
  return byUrgency(sets).flatMap((set, i) => set.tasks.slice(0, i === 0 ? undefined : sets.length > 2 ? 1 : 2).map((task) => ({ set, task })));
}

export interface AheadDay {
  date: string;
  minutes: number;
  exams: string[];
  mocks: string[];
  /** Subjects with ordinary study that day. */
  study: string[];
}

/** The coming days across subjects, so two exams in one week are seen in time. */
export function weekAhead(sets: SetToday[]): AheadDay[] {
  const days = new Map<string, AheadDay>();
  for (const set of byUrgency(sets)) {
    for (const d of set.next) {
      const day = days.get(d.date) ?? { date: d.date, minutes: 0, exams: [], mocks: [], study: [] };
      days.set(d.date, day);
      day.minutes += d.minutes;
      (d.date === set.examDate ? day.exams : d.mock ? day.mocks : day.study).push(set.title);
    }
  }
  return [...days.values()].sort((a, b) => a.date.localeCompare(b.date));
}

export type Peek = { kind: "formula"; latex: string; name: string } | { kind: "card"; front: string } | null;

/** Something real from the material to put on the board next to a task. */
export function peekFor(db: DatabaseSync, setId: string, topic?: string): Peek {
  const formulas = getArtifact<{ formulas: Formula[] }>(db, setId, "formulas")?.formulas ?? [];
  const words = (topic ?? "").toLowerCase().split(/[^\p{L}]+/u).filter((w) => w.length > 3);
  const match = formulas.find((f) => words.some((w) => f.name.toLowerCase().includes(w))) ?? formulas[0];
  if (match) return { kind: "formula", latex: match.latex, name: match.name };
  const card = dueCards(db, setId).find((c) => c.kind !== "derivation" && c.kind !== "occlusion" && c.front.length < 140 && !picturesIn(c.front).length);
  return card ? { kind: "card", front: card.front } : null;
}
