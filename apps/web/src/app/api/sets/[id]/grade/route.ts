import { z } from "zod";
import { getArtifact, getDb, recordAttempt, remarkAttempt } from "@/lib/db";
import { gradeAnswer, type TestQuestion } from "@/lib/generate";
import { jsonError } from "@/lib/http";
import { getProviderConfig } from "@/lib/settings";

const Body = z.object({ questionId: z.string(), answer: z.string().max(12_000), appeal: z.string().max(4000).optional() });

/** Grade a written answer against its marking scheme (and re-grade on appeal). */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const body = Body.safeParse(await req.json().catch(() => null));
  if (!body.success) return jsonError("Bad request.");
  const db = getDb();
  const find = (kind: "test" | "mock") => getArtifact<{ questions: TestQuestion[] }>(db, id, kind)?.questions.find((x) => x.id === body.data.questionId);
  const fromTest = find("test");
  const q = fromTest ?? find("mock");
  if (!q) return jsonError("Question not found. Generate a new test.", 404);
  try {
    const grade = await gradeAnswer(getProviderConfig(db, req.signal), q, body.data.answer, body.data.appeal);
    const result = { setId: id, activity: fromTest ? "test" : "mock", question: q.question, correct: grade.score >= q.marks * 0.6, score: grade.score / q.marks, given: body.data.answer, expected: q.scheme.map((s) => `- ${s.point}`).join("\n") };
    if (body.data.appeal) remarkAttempt(db, result);
    else recordAttempt(db, result);
    return Response.json(grade);
  } catch (e) {
    return jsonError((e as Error).message, req.signal.aborted ? 499 : 500);
  }
}
