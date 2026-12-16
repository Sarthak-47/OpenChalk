import { deleteStudySet, getDb, getStudySet } from "@/lib/db";
import { jsonError } from "@/lib/http";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_req: Request, { params }: Ctx) {
  const set = getStudySet(getDb(), (await params).id);
  return set ? Response.json(set) : jsonError("Not found", 404);
}

export async function DELETE(_req: Request, { params }: Ctx) {
  deleteStudySet(getDb(), (await params).id);
  return Response.json({ ok: true });
}
