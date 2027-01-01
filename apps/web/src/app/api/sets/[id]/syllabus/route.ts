import { z } from "zod";
import { getDb, getStudySet, listSources, sourceChunks } from "@/lib/db";
import { jsonError } from "@/lib/http";
import { saveSyllabus, syllabusFor, tickTopic } from "@/lib/syllabus";

const Body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("save"), text: z.string().trim().min(3).max(60_000) }),
  z.object({ action: z.literal("read"), sourceId: z.string().max(80) }),
  z.object({ action: z.literal("tick"), topic: z.string().max(200), known: z.boolean() }),
]);

/** The syllabus: save it from text, take the text of a file already added, or tick a topic. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const db = getDb();
  if (!getStudySet(db, id)) return jsonError("Study set not found", 404);
  const body = Body.safeParse(await req.json().catch(() => null));
  if (!body.success) return jsonError("Paste the syllabus first. Up to about 60,000 characters fit.");
  const b = body.data;
  if (b.action === "read") {
    if (!listSources(db, id).some((s) => s.id === b.sourceId)) return jsonError("This file is not here any more.", 404);
    return Response.json({ text: sourceChunks(db, b.sourceId).map((c) => c.text).join("\n").slice(0, 60_000) });
  }
  if (b.action === "tick") return tickTopic(db, id, b.topic, b.known) ? Response.json({ rows: syllabusFor(db, id) }) : jsonError("This topic is not in the syllabus any more. Reload the page.", 404);
  try {
    saveSyllabus(db, id, b.text);
    return Response.json({ rows: syllabusFor(db, id) });
  } catch (e) {
    return jsonError((e as Error).message);
  }
}
