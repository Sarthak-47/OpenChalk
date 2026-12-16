import { getDb } from "@/lib/db";
import { firstFiveMinutes } from "@/lib/generate";
import { jsonError } from "@/lib/http";
import { getProviderConfig } from "@/lib/settings";

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { goal } = ((await req.json().catch(() => ({}))) ?? {}) as { goal?: string };
  const db = getDb();
  try {
    return Response.json(await firstFiveMinutes(db, getProviderConfig(db), id, String(goal ?? "").slice(0, 500)));
  } catch (e) {
    return jsonError((e as Error).message, 500);
  }
}
