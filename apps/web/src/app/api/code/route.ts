import { z } from "zod";
import { deleteWork, isOwn, passWork, saveWork } from "@/lib/code/work";
import { problemById } from "@/lib/code/problems";
import { getDb } from "@/lib/db";
import { jsonError } from "@/lib/http";

const Id = z.string().max(80).refine((id) => /^own-[\w-]{1,60}$/.test(id) || !!problemById(id));
const Body = z.object({ id: Id, code: z.string().max(100_000), passed: z.boolean().optional(), looked: z.boolean().optional() });

/** Keeps what the student wrote. */
export async function PUT(req: Request) {
  const body = Body.safeParse(await req.json().catch(() => null));
  if (!body.success) return jsonError("This program is too long to save.");
  const { id, code, passed, looked } = body.data;
  const db = getDb();
  try {
    if (passed && !isOwn(id)) {
      const w = passWork(db, id, code, !!looked);
      return Response.json({ passes: w.passes, passedAt: w.passed_at });
    }
    saveWork(db, id, code);
    return Response.json({ ok: true });
  } catch (e) {
    return jsonError((e as Error).message, 500);
  }
}

export async function DELETE(req: Request) {
  const id = Id.safeParse(new URL(req.url).searchParams.get("id"));
  if (!id.success) return jsonError("Not found", 404);
  deleteWork(getDb(), id.data);
  return Response.json({ ok: true });
}
