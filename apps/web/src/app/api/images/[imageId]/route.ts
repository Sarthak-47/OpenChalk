import { getDb } from "@/lib/db";
import { jsonError } from "@/lib/http";
import { getImage } from "@/lib/occlusion";

export async function GET(_req: Request, { params }: { params: Promise<{ imageId: string }> }) {
  const img = getImage(getDb(), (await params).imageId);
  if (!img) return jsonError("Picture not found", 404);
  return new Response(new Uint8Array(img.data), { headers: { "content-type": img.mime, "cache-control": "private, max-age=31536000, immutable", "x-content-type-options": "nosniff" } });
}
