import { getDb } from "@/lib/db";
import { jsonError } from "@/lib/http";
import { getProviderConfig } from "@/lib/settings";
import { summarizeSession } from "@/lib/tutor/session";

/** Post-session summary; concepts the student struggled with become review cards. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { thread } = ((await req.json().catch(() => ({}))) ?? {}) as { thread?: string };
  const db = getDb();
  try {
    return Response.json(await summarizeSession(db, getProviderConfig(db), id, thread || "main"));
  } catch (e) {
    return jsonError((e as Error).message, 500);
  }
}
