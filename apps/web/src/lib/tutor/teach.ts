import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import { insertCards } from "../cards";
import { getArtifact, saveArtifact, tutorThread } from "../db";
import { chatJson, type ChatMessage, type ProviderConfig } from "../llm/providers";
import { CITE_RULES, resolveCitation, retrieve, type Citation } from "../rag";
import { forTutor } from "./prompts";

/**
 * Teach-back: the student explains, and Dev, a classmate who missed the
 * lecture, asks about whatever was vague. Explaining to someone shows gaps
 * that rereading hides. Dev never teaches; the check at the end does.
 */

export type PointStatus = "clear" | "partly" | "missing" | "wrong";

export interface TeachReport {
  points: { point: string; status: PointStatus; note: string; citation: Citation | null }[];
  next: string;
  cardsAdded: number;
}

export interface TeachSession {
  topic: string;
  thread: string;
  report?: TeachReport;
}

export function startTeach(db: DatabaseSync, setId: string, topic: string, now = new Date()): TeachSession {
  const s: TeachSession = { topic, thread: `teach:${now.getTime()}` };
  saveArtifact(db, setId, "teach", s);
  return s;
}

export const opener = (topic: string) => `I missed the class on ${topic}. Can you explain it to me from the start?`;

export function devMessages(topic: string, context: string, history: ChatMessage[], message: string): ChatMessage[] {
  return [
    {
      role: "system",
      content: `You are Dev, a friendly classmate who missed the lecture on "${topic}". The student is teaching you. You only know what they have told you so far.
Reply in one to three short, plain sentences: say back in your own words the part you followed, then ask ONE question.
- Ask about what they left vague, skipped or got wrong: a why, a condition, a unit, what a symbol means, or a simple example.
- If something they said is wrong, do not say so. Try it on a simple case and ask why the result looks odd.
- Never explain, correct, hint at or state anything they have not said. Never praise their teaching.
- If they ask you to explain, say you were hoping they could, and ask an easier question.
For your eyes only, what is true about the topic. Use it to choose your question, never repeat it or mention it:
${forTutor(context)}`,
    },
    { role: "assistant", content: opener(topic) },
    ...history,
    { role: "user", content: message },
    { role: "system", content: "Stay in character as Dev. Ask one question. Do not explain anything." },
  ];
}

/** Small models slip into talking about the student instead of to them. */
export function toYou(s: string): string {
  return s
    .replace(/\b(the student)['’]s\b/gi, (m) => (m[0] === "T" ? "Your" : "your"))
    .replace(/\b(the student) (was|is|has|does)\b/gi, (m, _s, v: string) => `${m[0] === "T" ? "You" : "you"} ${{ was: "were", is: "are", has: "have", does: "do" }[v.toLowerCase()]}`)
    .replace(/\bthe student\b/gi, (m) => (m[0] === "T" ? "You" : "you"))
    .replace(/\bThey (failed|did|mentioned|said|missed|stated|need|should|also)\b/g, "You $1");
}

const ReportOut = z.object({
  points: z.array(
    z.object({
      point: z.string().describe("One thing someone must understand about the topic"),
      status: z.enum(["clear", "partly", "missing", "wrong"]).describe("How well the student's own words covered it"),
      note: z.string().describe('Written to the student, starting with "You". clear: what you said well. Otherwise: what was missing or wrong, and the correct idea'),
      front: z.string().describe("A review question on this point"),
      back: z.string().describe("Its answer"),
      ref: z.string(),
      quote: z.string(),
    }),
  ),
  next: z.string().describe("One sentence: what to explain again, or what to try next"),
});

export async function reportTeach(db: DatabaseSync, cfg: ProviderConfig, setId: string): Promise<TeachReport> {
  const session = getArtifact<TeachSession>(db, setId, "teach");
  const said = session ? tutorThread(db, setId, session.thread) : [];
  if (!session || !said.some((m) => m.role === "user")) throw new Error("Explain something first.");
  const ctx = retrieve(db, setId, session.topic, 6);
  const out = await chatJson(
    cfg,
    [
      {
        role: "system",
        content: `A student explained "${session.topic}" to a classmate. Check the explanation against the passages.
List the 3 to 6 points that matter most for this topic, and for each say how well the STUDENT covered it. Judge meaning, not wording. What the classmate said does not count. Speak to the student as "you". LaTeX for maths.\n${CITE_RULES}`,
      },
      { role: "user", content: `Passages:\n${ctx.text}\n\nThe conversation:\n${said.map((m) => `${m.role === "user" ? "Student" : "Classmate"}: ${m.content}`).join("\n").slice(-12_000)}` },
    ],
    ReportOut,
    { temperature: 0.1 },
  );
  const points = out.points.slice(0, 6);
  const cardsAdded = insertCards(
    db,
    setId,
    points
      .filter((p) => p.status !== "clear" && p.front.trim() && p.back.trim())
      .map((p) => ({ kind: "basic" as const, front: p.front, back: p.back, tag: session.topic, citation: resolveCitation(ctx, p.ref, p.quote), origin: "mistake" as const, status: "active" as const })),
  );
  const report: TeachReport = { points: points.map((p) => ({ point: p.point, status: p.status, note: toYou(p.note), citation: resolveCitation(ctx, p.ref, p.quote) })), next: toYou(out.next), cardsAdded };
  saveArtifact(db, setId, "teach", { ...session, report } satisfies TeachSession);
  return report;
}
