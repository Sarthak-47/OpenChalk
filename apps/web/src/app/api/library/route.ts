import { z } from "zod";
import { checkWhole, getDb, goBackTo } from "@/lib/db";
import { libraryCopies } from "@/lib/db/connect";
import { NewerLibrary } from "@/lib/db/migrate";
import { refuse } from "@/lib/guard";
import { jsonError } from "@/lib/http";

/** Is the library whole, and which copies are there to go back to? */
export async function GET(req: Request) {
  const no = refuse(req);
  if (no) return no;
  let problem: string | null = null;
  try {
    checkWhole(getDb());
  } catch (e) {
    problem = (e as Error).message;
    if (e instanceof NewerLibrary) return Response.json({ whole: true, problem, copies: [] });
  }
  return Response.json({ whole: !problem, problem, copies: libraryCopies() });
}

/** Go back to one of those copies. */
export async function POST(req: Request) {
  const no = refuse(req);
  if (no) return no;
  const body = z.object({ copy: z.string().max(200) }).safeParse(await req.json().catch(() => null));
  if (!body.success) return jsonError("Choose a copy.");
  try {
    goBackTo(body.data.copy);
    return Response.json({ ok: true });
  } catch (e) {
    return jsonError(`Nothing was changed: ${(e as Error).message}`, 500);
  }
}
