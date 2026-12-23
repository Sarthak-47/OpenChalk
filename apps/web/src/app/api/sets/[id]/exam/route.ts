import { z } from "zod";
import { getArtifact, getDb, getStudySet, saveArtifact } from "@/lib/db";
import { studentNow } from "@/lib/clock";
import { isoDay, type ExamInfo } from "@/lib/exam";
import { jsonError } from "@/lib/http";

const Body = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  minutesPerDay: z.number().int().min(15).max(600),
  mockMinutes: z.number().int().min(15).max(240),
  triage: z.object({ follow: z.boolean(), known: z.array(z.string().max(200)).max(200) }).optional(),
});

/** Save the exam date and how much time there is each day. */
export async function PUT(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const db = getDb();
  if (!getStudySet(db, id)) return jsonError("Study set not found", 404);
  const body = Body.safeParse(await req.json().catch(() => null));
  if (!body.success) return jsonError("Give the exam date and minutes per day.");
  const before = getArtifact<ExamInfo>(db, id, "exam");
  const startedOn = (before?.date === body.data.date && before.startedOn) || isoDay(await studentNow());
  saveArtifact(db, id, "exam", { ...body.data, startedOn, triage: body.data.triage ?? before?.triage } satisfies ExamInfo);
  return Response.json({ ok: true });
}
