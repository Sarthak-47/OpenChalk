import { readPackage } from "@/lib/anki/read";
import { MAX_PACKAGE, subjectFromDeck } from "@/lib/anki/take";
import { getDb } from "@/lib/db";
import { refuse } from "@/lib/guard";
import { jsonError } from "@/lib/http";
import { importSet, MAX_FILE } from "@/lib/share";

/** Add a subject someone shared as an .openchalk file, or make one from an Anki deck. */
export async function POST(req: Request) {
  const no = refuse(req);
  if (no) return no;
  if (Number(req.headers.get("content-length") ?? 0) > MAX_PACKAGE) return jsonError("This file is too large.", 413);
  const bytes = new Uint8Array(await req.arrayBuffer());
  try {
    // A zip: Anki's decks are, ours are not.
    if (bytes[0] === 0x50 && bytes[1] === 0x4b) return Response.json({ id: await subjectFromDeck(getDb(), await readPackage(bytes)), cards: true });
    if (bytes.length > MAX_FILE) return jsonError("This file is too large.", 413);
    const json = new TextDecoder().decode(bytes);
    return Response.json({ id: importSet(getDb(), json) });
  } catch (e) {
    return jsonError((e as Error).message);
  }
}
