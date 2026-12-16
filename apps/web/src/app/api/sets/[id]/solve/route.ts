import { z } from "zod";
import { getDb } from "@/lib/db";
import { jsonError } from "@/lib/http";
import { transcribeImage } from "@/lib/ingest";
import { retrieve } from "@/lib/rag";
import { getProviderConfig } from "@/lib/settings";
import { checkFinalAnswer, checkWorking, solveProblem, type Solution } from "@/lib/solve";

const DataUrl = z.string().regex(/^data:image\/(png|jpe?g|webp|gif);base64,/).max(15_000_000);

const Body = z.discriminatedUnion("action", [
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
  const cfg = getProviderConfig(db);
  try {
    const b = body.data;
    if (b.action === "solve") {
      let problem = b.problem?.trim() ?? "";
      if (b.image) problem = `${problem}\n${await transcribeImage(cfg, b.image)}`.trim();
      if (!problem) return jsonError("Type the problem or add a photo of it.");
      const ctx = retrieve(db, id, problem, 4);
      return Response.json({ solution: await solveProblem(cfg, problem, ctx.text), problem });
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
