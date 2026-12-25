import { getDb, getStudySet } from "@/lib/db";
import { refuse } from "@/lib/guard";
import { jsonError, ndjson } from "@/lib/http";
import { ingestFile, ingestSegments, ingestText } from "@/lib/ingest";
import { fetchSource, transcriptToSegments } from "@/lib/ingest/web";
import { getProviderConfig } from "@/lib/settings";

type Ctx = { params: Promise<{ id: string }> };

const MAX_BYTES = 200 * 1024 * 1024;

/** Upload files and/or pasted text. Streams progress as NDJSON. */
export async function POST(req: Request, { params }: Ctx) {
  const no = refuse(req);
  if (no) return no;
  const { id } = await params;
  const db = getDb();
  if (!getStudySet(db, id)) return jsonError("Study set not found", 404);
  const form = await req.formData().catch(() => null);
  if (!form) return jsonError("Send files as multipart form data.");
  const files = form.getAll("files").filter((f): f is File => f instanceof File && f.size > 0);
  const text = String(form.get("text") ?? "").trim();
  const title = String(form.get("title") ?? "").trim() || "Pasted text";
  const url = String(form.get("url") ?? "").trim();
  if (files.length === 0 && !text && !url) return jsonError("Choose a file, paste some text or add a link.");
  const cfg = getProviderConfig(db, req.signal);

  return ndjson(async (send) => {
    const added: { name: string; chunks: number }[] = [];
    const failed: { name: string; error: string }[] = [];
    if (text) {
      const spoken = transcriptToSegments(text);
      const src = spoken ? ingestSegments(db, id, "youtube", title, spoken) : ingestText(db, id, title, text);
      added.push({ name: src.name, chunks: src.chunks });
      send({ type: "progress", message: `Added “${title}”.` });
    }
    if (url) {
      try {
        send({ type: "progress", message: `Fetching ${url}…` });
        const got = await fetchSource(url, req.signal);
        const src = got.file
          ? await ingestFile(db, cfg, id, got.file, (message) => send({ type: "progress", message }))
          : ingestSegments(db, id, got.kind, got.name, got.segments);
        added.push({ name: src.name, chunks: src.chunks });
        send({ type: "progress", message: `Added “${src.name}” (${src.chunks} passages).` });
      } catch (e) {
        failed.push({ name: url, error: (e as Error).message });
        send({ type: "progress", message: `Could not add the link: ${(e as Error).message}` });
      }
    }
    for (const f of files) {
      if (f.size > MAX_BYTES) {
        failed.push({ name: f.name, error: "File is larger than 200 MB." });
        continue;
      }
      try {
        const bytes = new Uint8Array(await f.arrayBuffer());
        const src = await ingestFile(db, cfg, id, { name: f.name, type: f.type, bytes }, (message) => send({ type: "progress", message }));
        added.push({ name: src.name, chunks: src.chunks });
        send({ type: "progress", message: `Added ${f.name} (${src.chunks} passages).` });
      } catch (e) {
        failed.push({ name: f.name, error: (e as Error).message });
        send({ type: "progress", message: `Could not add ${f.name}: ${(e as Error).message}` });
      }
    }
    return { added, failed };
  }, req.signal);
}
