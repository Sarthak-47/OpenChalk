import { getDb } from "@/lib/db";
import { refuse } from "@/lib/guard";
import { jsonError } from "@/lib/http";
import { importSet, MAX_FILE } from "@/lib/share";

/** Add a subject someone shared as an .openchalk file. */
export async function POST(req: Request) {
  const no = refuse(req);
  if (no) return no;
  if (Number(req.headers.get("content-length") ?? 0) > MAX_FILE) return jsonError("This file is too large.", 413);
  const json = await req.text();
  if (json.length > MAX_FILE) return jsonError("This file is too large.", 413);
  try {
    return Response.json({ id: importSet(getDb(), json) });
  } catch (e) {
    return jsonError((e as Error).message);
  }
}
