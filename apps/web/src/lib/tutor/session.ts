import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import { insertCards } from "../cards";
import { getArtifact, saveArtifact, tutorThread } from "../db";
import { chatJson, type ProviderConfig } from "../llm/providers";
import type { LessonStage } from "./prompts";
import { nextHelp, type HelpLevel, type ProblemState, type StudentAction } from "./policy";

/** Per-thread tutor state: where the student is on the help ladder. */

export interface TutorState extends ProblemState {
  lesson?: LessonStage;
}

const key = (thread: string) => `tutor:${thread}`;

export function loadState(db: DatabaseSync, setId: string, thread: string): TutorState {
  return getArtifact<TutorState>(db, setId, key(thread)) ?? { attempts: 0, given: null };
}

export function saveState(db: DatabaseSync, setId: string, thread: string, s: TutorState): void {
  saveArtifact(db, setId, key(thread), s);
}

const SHOW_ME = /\b(show me|just tell me|give me the (answer|solution)|what('s| is) the answer|solve it)\b/i;
const HELP = /\b(hint|help|stuck|no idea|don'?t know|dont know|idk|confused|lost|explain|what do i do|how do i)\b/i;
const NEW_TOPIC = /\b(new (topic|question|problem)|next (topic|question|problem)|teach me|let'?s (do|start|learn))\b/i;

/** Read the student's message as an attempt, a help request or "show me". */
export function classify(message: string): StudentAction {
  if (SHOW_ME.test(message)) return { kind: "show_me" };
  if (HELP.test(message) && message.length < 160) return { kind: "ask_for_help" };
  // Treat anything else as an attempt; the model decides if it is right.
  return { kind: "attempt", correct: false };
}

export function isNewTopic(message: string): boolean {
  return NEW_TOPIC.test(message);
}

/** Advance the ladder for this message and return the help allowed now. */
export function stepState(state: TutorState, message: string): { help: HelpLevel; state: TutorState } {
  const fresh = isNewTopic(message) ? { ...state, attempts: 0, given: null } : state;
  const action = classify(message);
  const help = nextHelp(fresh, action) ?? "question";
  return {
    help,
    state: { ...fresh, attempts: fresh.attempts + (action.kind === "attempt" ? 1 : 0), given: help },
  };
}

/* ---------- after a session: summary and mistakes → cards ---------- */

const SummaryOut = z.object({
  summary: z.string().describe("3–5 sentences: what was covered and how the student did"),
  struggled: z
    .array(z.object({ concept: z.string(), front: z.string().describe("Review question"), back: z.string().describe("Correct answer") }))
    .describe("Concepts the student got wrong or needed help with"),
  next: z.string().describe("One suggestion for the next session"),
});
export type SessionSummary = z.infer<typeof SummaryOut> & { cardsAdded: number; at: string };

export async function summarizeSession(db: DatabaseSync, cfg: ProviderConfig, setId: string, thread: string): Promise<SessionSummary> {
  const msgs = tutorThread(db, setId, thread);
  if (msgs.length === 0) throw new Error("Nothing to summarise yet.");
  const transcript = msgs.map((m) => `${m.role === "user" ? "Student" : "Tutor"}: ${m.content}`).join("\n").slice(-16_000);
  const out = await chatJson(cfg, [
    { role: "system", content: "Summarise this tutoring session for the student. List every concept they got wrong or needed help with as a review flashcard. Use LaTeX for maths." },
    { role: "user", content: transcript },
  ], SummaryOut);
  const cardsAdded = insertCards(
    db,
    setId,
    out.struggled.map((s) => ({ kind: "basic" as const, front: s.front, back: s.back, tag: s.concept, origin: "mistake" as const, status: "active" as const })),
  );
  const summary = { ...out, cardsAdded, at: new Date().toISOString() };
  saveArtifact(db, setId, `summary:${thread}`, summary);
  return summary;
}
