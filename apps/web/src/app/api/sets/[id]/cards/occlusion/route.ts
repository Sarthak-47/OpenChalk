import { z } from "zod";
import { getDb, getStudySet } from "@/lib/db";
import { jsonError } from "@/lib/http";
import { addOcclusionCards } from "@/lib/occlusion";

const unit = z.number().min(0).max(1);
const Body = z.object({
  title: z.string().trim().min(1).max(200),
  image: z.string().max(15_000_000),
  boxes: z.array(z.object({ x: unit, y: unit, w: unit, h: unit, label: z.string().trim().min(1).max(500) })).min(1).max(60),
});

/** Make picture cards: one for each covered part. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const db = getDb();
  if (!getStudySet(db, id)) return jsonError("Study set not found", 404);
  const body = Body.safeParse(await req.json().catch(() => null));
  if (!body.success) return jsonError("Name the picture, and say what is under each cover.");
  try {
    return Response.json({ added: addOcclusionCards(db, id, body.data.title, body.data.image, body.data.boxes) });
  } catch (e) {
    return jsonError((e as Error).message);
  }
}
