import { z } from "zod";
import { getArtifact, getDb, getStudySet } from "@/lib/db";
import { generateCards, generateFormulas, generateNotes, generateQuiz, generateTest, NOTE_LEVELS } from "@/lib/generate";
import { jsonError, ndjson } from "@/lib/http";
import { mockQuestionCount } from "@/lib/exam";
import { addRecalls, generatePodcast, type Podcast } from "@/lib/podcast";
import { generateMindMap } from "@/lib/mindmap";
import { generateExamMap } from "@/lib/papers";
import { getProviderConfig } from "@/lib/settings";

const Body = z.object({
  kind: z.enum(["notes", "cards", "quiz", "formulas", "test", "mock", "podcast", "recalls", "exammap", "mindmap"]),
  level: z.enum(Object.keys(NOTE_LEVELS) as [keyof typeof NOTE_LEVELS]).optional(),
  count: z.number().int().min(1).max(30).optional(),
  minutes: z.number().int().min(2).max(240).optional(),
  focus: z.string().max(200).optional(),
});

/** Generate study material from a set. Streams progress, then the result. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const db = getDb();
  if (!getStudySet(db, id)) return jsonError("Study set not found", 404);
  const body = Body.safeParse(await req.json().catch(() => null));
  if (!body.success) return jsonError("Unknown kind.");
  const cfg = getProviderConfig(db);
  const progress = (send: (o: unknown) => void) => (message: string) => send({ type: "progress", message });

  return ndjson(async (send) => {
    const p = progress(send);
    switch (body.data.kind) {
      case "notes":
        return generateNotes(db, cfg, id, body.data.level ?? "standard", p);
      case "cards":
        return { added: await generateCards(db, cfg, id, p) };
      case "quiz":
        return generateQuiz(db, cfg, id, body.data.count ?? 8, p);
      case "formulas":
        return generateFormulas(db, cfg, id, p);
      case "test":
        return generateTest(db, cfg, id, body.data.count ?? 4, p);
      case "mock": {
        const minutes = body.data.minutes ?? 60;
        return generateTest(db, cfg, id, mockQuestionCount(minutes), p, { kind: "mock", minutes });
      }
      case "podcast":
        return generatePodcast(db, cfg, id, { minutes: Math.min(30, body.data.minutes ?? 5), focus: body.data.focus }, p);
      case "exammap":
        return generateExamMap(db, cfg, id, p);
      case "mindmap":
        return generateMindMap(db, cfg, id, p);
      case "recalls": {
        const episode = getArtifact<Podcast>(db, id, "podcast");
        if (!episode) throw new Error("Make an episode first.");
        return addRecalls(db, cfg, id, episode, p);
      }
    }
  }, req.signal);
}
