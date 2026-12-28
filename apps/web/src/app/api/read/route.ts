import { z } from "zod";
import { getDb } from "@/lib/db";
import { jsonError } from "@/lib/http";
import { transcribeImage } from "@/lib/ingest";
import { getProviderConfig } from "@/lib/settings";

const Body = z.object({ image: z.string().regex(/^data:image\/(png|jpe?g|webp|gif);base64,/).max(15_000_000) });

/** What a photo says, as text, so that a question can go with it. */
export async function POST(req: Request) {
  const body = Body.safeParse(await req.json().catch(() => null));
  if (!body.success) return jsonError("Choose a picture first.");
  try {
    const text = (await transcribeImage(getProviderConfig(getDb()), body.data.image, req.signal)).trim();
    return text ? Response.json({ text }) : jsonError("Nothing could be read in the photo. Type your question instead.");
  } catch (e) {
    return jsonError(`The photo could not be read (${(e as Error).message}). Type your question instead, or choose a vision model in Settings.`, 500);
  }
}
