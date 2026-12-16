import { z } from "zod";
import { createStudySet, getDb, listStudySets } from "@/lib/db";
import { jsonError } from "@/lib/http";

export function GET() {
  return Response.json(listStudySets(getDb()));
}

const Body = z.object({ title: z.string().trim().min(1).max(200), subject: z.string().trim().max(200).optional() });

export async function POST(req: Request) {
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return jsonError("Give the study set a title.");
  return Response.json(createStudySet(getDb(), parsed.data.title, parsed.data.subject || null));
}
