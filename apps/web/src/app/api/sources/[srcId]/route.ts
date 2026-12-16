import { deleteSource, getDb } from "@/lib/db";

export async function DELETE(_req: Request, { params }: { params: Promise<{ srcId: string }> }) {
  deleteSource(getDb(), (await params).srcId);
  return Response.json({ ok: true });
}
