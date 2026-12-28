import { z } from "zod";
import { insertCards, listCards } from "@/lib/cards";
import { getChat } from "@/lib/chats";
import { getDb, tutorThread } from "@/lib/db";
import { jsonError } from "@/lib/http";
import { chatJson } from "@/lib/llm/providers";
import { getProviderConfig } from "@/lib/settings";
import { readable } from "@/lib/tutor/session";

const Out = z.object({ cards: z.array(z.object({ front: z.string().describe("A question that can be answered without seeing the chat"), back: z.string().describe("The answer, one or two sentences") })).max(8) });

/** Flashcards of what a chat explained. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string; thread: string }> }) {
  const { id, thread: raw } = await params;
  const thread = decodeURIComponent(raw);
  const db = getDb();
  const chat = getChat(db, id, thread);
  const said = tutorThread(db, id, thread).map((m) => `${m.role === "user" ? "Student" : "Tutor"}: ${readable(m.content)}`).join("\n").slice(-14_000);
  if (!chat || !said) return jsonError("There is nothing to make cards from yet.");
  try {
    const out = await chatJson(getProviderConfig(db), [
      { role: "system", content: "Write 2 to 6 flashcards of the ideas the tutor explained in this chat. One idea per card, only things that were said and are right. Each must make sense on its own. LaTeX between $ signs for maths." },
      { role: "user", content: said },
    ], Out, { signal: req.signal, think: false });
    const have = new Set(listCards(db, id).map((c) => c.front.trim().toLowerCase()));
    const cards = out.cards.filter((c) => c.front.trim() && c.back.trim() && !have.has(c.front.trim().toLowerCase()));
    return Response.json({ added: insertCards(db, id, cards.map((c) => ({ kind: "basic" as const, front: c.front, back: c.back, tag: chat.title, origin: "generated" as const, status: "active" as const }))) });
  } catch (e) {
    return jsonError((e as Error).message, 500);
  }
}
