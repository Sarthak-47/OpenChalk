import { z } from "zod";
import { getDb, getStudySet } from "@/lib/db";
import { jsonError } from "@/lib/http";
import { transcribeImage } from "@/lib/ingest";
import { chat } from "@/lib/llm/providers";
import { retrieve } from "@/lib/rag";
import { getProviderConfig } from "@/lib/settings";
import { checkFinalAnswer, checkWorking, solveProblem, type Solution } from "@/lib/solve";

const DataUrl = z.string().regex(/^data:image\/(png|jpe?g|webp|gif);base64,/).max(15_000_000);

const Body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("problem"), topic: z.string().max(200) }),
  z.object({ action: z.literal("solve"), problem: z.string().max(6000).optional(), image: DataUrl.optional() }),
  z.object({ action: z.literal("answer"), solution: z.custom<Solution>(), answer: z.string().min(1).max(500) }),
  z.object({ action: z.literal("working"), solution: z.custom<Solution>(), working: z.string().max(8000).optional(), image: DataUrl.optional() }),
]);

/** Solve: verified step-by-step solutions, answer checks, and "find my mistake". */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const body = Body.safeParse(await req.json().catch(() => null));
  if (!body.success) return jsonError("Bad request.");
  const db = getDb();
  if (!getStudySet(db, id)) return jsonError("Study set not found.", 404);
  const cfg = getProviderConfig(db);
  try {
    const b = body.data;
    if (b.action === "problem") {
      const ctx = retrieve(db, id, b.topic, 5);
      const problem = await chat(
        cfg,
        [
          { role: "system", content: "Write ONE exam-style problem on the topic, with every value needed to solve it and a definite answer. Use the methods in the passages with new numbers. Reply with the problem only: no solution, no hint, no title. LaTeX between $ signs for maths." },
          { role: "user", content: `Topic: ${b.topic}\n\nPassages:\n${ctx.text}` },
        ],
        { signal: req.signal, temperature: 0.8 },
      );
      return Response.json({ problem: problem.trim() });
    }
    if (b.action === "solve") {
      let problem = b.problem?.trim() ?? "";
      if (b.image) problem = `${problem}\n${await transcribeImage(cfg, b.image)}`.trim();
      if (!problem) return jsonError("Type the problem or add a photo of it.");
      const ctx = retrieve(db, id, problem, 4);
      return Response.json({ solution: await solveProblem(cfg, problem, ctx.text, req.signal), problem });
    }
    if (b.action === "answer") return Response.json(await checkFinalAnswer(b.solution, b.answer));
    let working = b.working?.trim() ?? "";
    if (b.image) working = `${working}\n${await transcribeImage(cfg, b.image)}`.trim();
    if (!working) return jsonError("Type your working or add a photo of it.");
    return Response.json({ check: await checkWorking(cfg, b.solution, working), working });
  } catch (e) {
    return jsonError((e as Error).message, 500);
  }
}
