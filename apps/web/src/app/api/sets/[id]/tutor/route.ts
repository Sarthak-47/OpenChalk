import { z } from "zod";
import { addTutorMessage, getDb, getStudySet, tutorThread } from "@/lib/db";
import { NOTE_LEVELS } from "@/lib/generate";
import { jsonError, textStream } from "@/lib/http";
import { chatStream, type ChatMessage } from "@/lib/llm/providers";
import { retrieve } from "@/lib/rag";
import { getProviderConfig } from "@/lib/settings";
import { helpReminder, LESSON_STAGES, tutorSystem } from "@/lib/tutor/prompts";
import { loadState, saveState, stepState } from "@/lib/tutor/session";

const Body = z.object({
  thread: z.string().min(1).max(80),
  message: z.string().min(1).max(8000),
  lesson: z.enum(Object.keys(LESSON_STAGES) as [keyof typeof LESSON_STAGES]).optional(),
  level: z.enum(Object.keys(NOTE_LEVELS) as [keyof typeof NOTE_LEVELS]).optional(),
});

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const thread = new URL(req.url).searchParams.get("thread") ?? "main";
  return Response.json(tutorThread(getDb(), id, thread));
}

/** Text tutor turn. Streams the reply as plain text. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const db = getDb();
  if (!getStudySet(db, id)) return jsonError("Study set not found", 404);
  const body = Body.safeParse(await req.json().catch(() => null));
  if (!body.success) return jsonError("Type a message.");
  const { thread, message, lesson, level } = body.data;

  const history = tutorThread(db, id, thread).slice(-12);
  const lastTutor = [...history].reverse().find((m) => m.role === "assistant")?.content ?? "";
  const ctx = retrieve(db, id, `${message} ${lastTutor.slice(0, 300)}`, 6);

  const prev = loadState(db, id, thread);
  // Changing lesson stage starts a fresh problem on the ladder.
  const base = lesson && prev.lesson !== lesson ? { attempts: 0, given: null, lesson } : { ...prev, lesson };
  const { help, state } = stepState(base, message);
  saveState(db, id, thread, state);

  const messages: ChatMessage[] = [
    { role: "system", content: tutorSystem({ help, context: ctx.text, lesson, level: level ? NOTE_LEVELS[level] : undefined }) },
    ...history.map((m) => ({ role: m.role as "user" | "assistant", content: m.content })),
    { role: "user", content: message },
    { role: "system", content: helpReminder(help) },
  ];
  addTutorMessage(db, id, thread, "user", message);
  const cfg = getProviderConfig(db);
  return textStream(chatStream(cfg, messages, { signal: req.signal }), (full) => addTutorMessage(db, id, thread, "assistant", full));
}
