import { BadBackup, LIMITS, readBackup, writeBackup } from "@/lib/backup";
import { getDb, getSetting, setSetting } from "@/lib/db";
import { keepCopy } from "@/lib/db/connect";
import { refuse } from "@/lib/guard";
import { jsonError } from "@/lib/http";
import { settleChats } from "@/lib/chats";
import { mergeRows } from "@/lib/merge";
import { dropLostFiles } from "@/lib/slides";

/** A short made-up name for this copy of the library. It says nothing about the computer. */
function deviceName(db: ReturnType<typeof getDb>): string {
  const known = getSetting<string>(db, "device");
  if (known) return known;
  const made = crypto.randomUUID().slice(0, 8);
  setSetting(db, "device", made);
  return made;
}

/** The whole library as one file, without settings or keys. */
export async function GET(req: Request) {
  const no = refuse(req);
  if (no) return no;
  const db = getDb();
  let leftOut = 0;
  const device = deviceName(db);
  const file = await writeBackup(db, device, () => leftOut++);
  return new Response(file, {
    headers: {
      "content-type": "application/octet-stream",
      "content-disposition": `attachment; filename="OpenChalk ${new Date().toISOString().slice(0, 10)}.openchalk-backup"`,
      "x-left-out": String(leftOut),
      "x-device": device,
    },
  });
}

/** Join a backup into this library. ?bringBack=id,id also restores what was deleted or replaced here. */
export async function POST(req: Request) {
  const no = refuse(req);
  if (no) return no;
  if (Number(req.headers.get("content-length") ?? 0) > LIMITS.packed) return jsonError("This file is too large to be an OpenChalk backup.", 413);
  const bringBack = (new URL(req.url).searchParams.get("bringBack") ?? "").split(",").filter(Boolean);
  try {
    const { header, rows, unusable } = await readBackup(await req.blob());
    const db = getDb();
    if (db.prepare("SELECT 1 FROM study_sets LIMIT 1").get()) keepCopy(db, "before-restore");
    const { added, deletedHere, older, rescheduled, skipped } = mergeRows(db, rows, { bringBack });
    settleChats(db);
    dropLostFiles(db);
    return Response.json({ createdAt: header.createdAt, added, deletedHere, older, rescheduled, skipped: skipped + unusable });
  } catch (e) {
    if (e instanceof BadBackup) return jsonError(e.message);
    console.error(e);
    return jsonError("The backup could not be added, so nothing was changed.", 500);
  }
}
