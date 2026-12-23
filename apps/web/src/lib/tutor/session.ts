import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import { insertCards } from "../cards";
import { getArtifact, saveArtifact, tutorThread } from "../db";
import { chatJson, type ProviderConfig } from "../llm/providers";
import { FRESH, type TutorState } from "./policy";
import type { LessonStage } from "./prompts";

/** Per-thread tutor state: the lesson plan, the open question and tries at it. */

export type ThreadState = TutorState & { lesson?: LessonStage };

const key = (thread: string) => `tutor:${thread}`;

export function loadState(db: DatabaseSync, setId: string, thread: string): ThreadState {
  // Older versions kept other fields here; start those threads afresh.
  const s = getArtifact<Partial<ThreadState>>(db, setId, key(thread));
  return { ...FRESH, ...(typeof s?.tries === "number" ? s : {}) };
}

export function saveState(db: DatabaseSync, setId: string, thread: string, s: ThreadState): void {
  saveArtifact(db, setId, key(thread), s);
}

/** The last question in a written reply, if it ends on one. */
export function questionIn(reply: string): string | undefined {
  const tail = reply.replace(/\([^()]*[¶,][^()]*\)\s*$/g, "").trim().split(/\n+/).slice(-2).join(" ");
  const m = /(?:^|[.!?]\s+)((?:(?![.!?]\s)[^\n])*\?)[*_\s]*$/.exec(tail) ?? /((?:Try|Find|Calculate|Compute|Work out|Fill in|Solve)\b[^\n]*)$/.exec(tail);
  return m?.[1].trim().slice(-400);
}

/** What was said in a live turn, from the board events it is stored as. */
export function readable(content: string): string {
  if (!content.trimStart().startsWith("{")) return content;
  return content
    .split("\n")
    .map((l) => {
      try {
        const e = JSON.parse(l) as { t: string; text?: string; prompt?: string; latex?: string };
        return e.t === "say" ? e.text : e.t === "await_student" ? e.prompt : e.t === "draw" && e.latex ? `[board: ${e.latex}]` : "";
      } catch {
        return "";
      }
    })
    .filter(Boolean)
    .join(" ");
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
  const transcript = msgs.map((m) => `${m.role === "user" ? "Student" : "Tutor"}: ${readable(m.content)}`).join("\n").slice(-16_000);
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
