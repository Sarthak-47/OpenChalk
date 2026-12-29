import { z } from "zod";
import { boardOf, CHAT_TYPES, createChat, fileQuestion, listChats } from "@/lib/chats";
import { studentNow } from "@/lib/clock";
import { createStudySet, getArtifact, getDb, getStudySet, listStudySets } from "@/lib/db";
import { WEBSITE } from "@/lib/edition";
import { daysUntil, type ExamInfo } from "@/lib/exam";
import { jsonError } from "@/lib/http";
import { algorithmFor } from "@/lib/math/algorithms";
import { providerInfo } from "@/lib/llm/catalog";
import { getProviderConfig } from "@/lib/settings";

/** Everything the menu shows: the subjects, nearest exam first, and the chats in each. */
export async function GET() {
  const db = getDb();
  const now = await studentNow();
  const subjects = listStudySets(db)
    .map((s) => {
      const info = getArtifact<ExamInfo>(db, s.id, "exam");
      const days = info ? daysUntil(info.date, now) : -1;
      return { id: s.id, title: s.title, days: days >= 0 ? days : null, board: boardOf(db, s.id) };
    })
    .sort((a, b) => (a.days ?? Infinity) - (b.days ?? Infinity) || 0);
  const chats = listChats(db).map(({ setId, thread, title, type, pinned }) => ({ setId, thread, title, type, pinned: Boolean(pinned) }));
  const cfg = getProviderConfig(db);
  const { label, needsKey } = providerInfo(cfg.provider);
  const place = !needsKey ? "Running on this computer" : WEBSITE && !cfg.apiKey ? "No AI connected yet" : `Answers from ${label}`;
  return Response.json({ subjects, chats, place }, { headers: { "cache-control": "no-store" } });
}

const Body = z.object({
  /** Left out: the subject is chosen from the question. */
  setId: z.string().max(100).optional(),
  type: z.enum(CHAT_TYPES).default("chat"),
  title: z.string().max(200).optional(),
  ask: z.string().trim().max(8000).optional(),
  source: z.string().max(100).optional(),
  page: z.number().int().min(1).optional(),
});

export async function POST(req: Request) {
  const body = Body.safeParse(await req.json().catch(() => null));
  if (!body.success) return jsonError("Type a question first.");
  const { setId, ...chat } = body.data;
  // "Run Dijkstra on this graph" has an exact answer, and Solve is where it is worked out by code.
  if (chat.type === "chat" && chat.ask && !/\b(?:explain|teach|show|draw|understand)\b/i.test(chat.ask) && algorithmFor(chat.ask)) chat.type = "solve";
  const db = getDb();
  if (setId && !getStudySet(db, setId)) return jsonError("Subject not found.", 404);
  const chosen = setId ?? (await fileQuestion(db, getProviderConfig(db), chat.ask ?? chat.title ?? "", { signal: AbortSignal.any([req.signal, AbortSignal.timeout(12_000)]) })) ?? createStudySet(db, "My questions").id;
  return Response.json({ ...createChat(db, chosen, chat), subject: getStudySet(db, chosen)!.title });
}
