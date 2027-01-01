import { z } from "zod";
import { getArtifact, getDb, getStudySet } from "@/lib/db";
import { generateCards, generateFormulas, generateNotes, generateQuiz, generateTest, NOTE_LEVELS } from "@/lib/generate";
import { generateGate } from "@/lib/gate";
import { jsonError, ndjson } from "@/lib/http";
import { mockQuestionCount } from "@/lib/exam";
import { addRecalls, generatePodcast, type Podcast } from "@/lib/podcast";
import { generateMindMap } from "@/lib/mindmap";
import { generateExamMap } from "@/lib/papers";
import { getProviderConfig } from "@/lib/settings";

const Body = z.object({
  kind: z.enum(["notes", "cards", "quiz", "formulas", "test", "mock", "gate", "podcast", "recalls", "exammap", "mindmap"]),
  level: z.enum(Object.keys(NOTE_LEVELS) as [keyof typeof NOTE_LEVELS]).optional(),
  count: z.number().int().min(1).max(65).optional(),
  minutes: z.number().int().min(2).max(240).optional(),
  focus: z.string().max(200).optional(),
});

const running = new Set<string>();

/** Generate study material from a set. Streams progress, then the result. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const db = getDb();
  if (!getStudySet(db, id)) return jsonError("Study set not found", 404);
  const body = Body.safeParse(await req.json().catch(() => null));
  if (!body.success) return jsonError("Unknown kind.");
  const cfg = getProviderConfig(db, req.signal);
  // Two tabs, or a double click, must not write the same thing twice.
  const job = `${id}:${body.data.kind}`;
  if (running.has(job)) return jsonError("This is already being made. Wait for it to finish.", 409);
  running.add(job);
  const progress = (send: (o: unknown) => void) => (message: string, kind?: "warning") => send({ type: kind ?? "progress", message });

  return ndjson(async (send) => {
    try {
      const p = progress(send);
      switch (body.data.kind) {
        case "notes":
          return await generateNotes(db, cfg, id, body.data.level ?? "standard", p);
        case "cards":
          return { added: await generateCards(db, cfg, id, p) };
        case "quiz":
          return await generateQuiz(db, cfg, id, Math.min(30, body.data.count ?? 8), p, body.data.focus);
        case "formulas":
          return await generateFormulas(db, cfg, id, p);
        case "test":
          return await generateTest(db, cfg, id, Math.min(30, body.data.count ?? 4), p);
        case "mock": {
          const minutes = body.data.minutes ?? 60;
          await generateTest(db, cfg, id, mockQuestionCount(minutes), p, { kind: "mock", minutes });
          // The paper as it was saved: the answers are kept under its date.
          return getArtifact(db, id, "mock");
        }
        case "gate":
          return await generateGate(db, cfg, id, body.data.count ?? 20, p);
        case "podcast":
          return await generatePodcast(db, cfg, id, { minutes: Math.min(30, body.data.minutes ?? 5), focus: body.data.focus }, p);
        case "exammap":
          return await generateExamMap(db, cfg, id, p);
        case "mindmap":
          return await generateMindMap(db, cfg, id, p);
        case "recalls": {
          const episode = getArtifact<Podcast>(db, id, "podcast");
          if (!episode) throw new Error("Make an episode first.");
          return await addRecalls(db, cfg, id, episode, p);
        }
      }
    } finally {
      running.delete(job);
    }
  }, req.signal);
}
