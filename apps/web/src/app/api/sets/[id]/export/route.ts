import { writePackage } from "@/lib/anki/write";
import { listCards, toCsv } from "@/lib/cards";
import { getArtifact, getDb, getStudySet } from "@/lib/db";
import { notesToMarkdown, type Notes } from "@/lib/generate";
import { jsonError } from "@/lib/http";
import { exportSet } from "@/lib/share";
import { getImage } from "@/lib/occlusion";
import { podcastToMarkdown, type Podcast } from "@/lib/podcast";

function file(name: string, body: string | Uint8Array<ArrayBuffer>, type: string) {
  return new Response(body, {
    headers: { "content-type": typeof body === "string" ? `${type}; charset=utf-8` : type, "content-disposition": `attachment; filename="${name.replace(/[^\w.-]+/g, "_")}"` },
  });
}

/** /api/sets/:id/export?what=notes|cards|podcast|share&format=md|csv|anki|json */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const db = getDb();
  const set = getStudySet(db, id);
  if (!set) return jsonError("Study set not found", 404);
  const url = new URL(req.url);
  const what = url.searchParams.get("what");
  const format = url.searchParams.get("format");

  if (what === "notes") {
    const notes = getArtifact<Notes>(db, id, "notes");
    if (!notes) return jsonError("Generate notes first.");
    return format === "json" ? file(`${set.title}-notes.json`, JSON.stringify(notes, null, 2), "application/json") : file(`${set.title}-notes.md`, notesToMarkdown(set.title, notes), "text/markdown");
  }
  if (what === "cards") {
    const cards = listCards(db, id, "active");
    if (format === "csv") return file(`${set.title}-cards.csv`, toCsv(cards), "text/csv");
    if (format === "anki") return file(`${set.title}.apkg`, (await writePackage(cards, `OpenChalk::${set.title.replace(/::/g, ":")}`, (p) => getImage(db, p))) as Uint8Array<ArrayBuffer>, "application/octet-stream");
    return file(`${set.title}-cards.json`, JSON.stringify(cards.map(({ fsrs, ...c }) => ({ ...c, due: fsrs.due })), null, 2), "application/json");
  }
  if (what === "podcast") {
    const p = getArtifact<Podcast>(db, id, "podcast");
    if (!p) return jsonError("Make an episode first.");
    return file(`${set.title}-podcast.md`, podcastToMarkdown(p), "text/markdown");
  }
  if (what === "share") return file(`${set.title}.openchalk`, JSON.stringify(exportSet(db, id, { sources: url.searchParams.get("sources") === "1" })), "application/json");
  return jsonError("Unknown export.");
}
