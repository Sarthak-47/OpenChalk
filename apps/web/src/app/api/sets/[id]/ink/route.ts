import { z } from "zod";
import { getDb } from "@/lib/db";
import { jsonError } from "@/lib/http";
import { chat } from "@/lib/llm/providers";
import { getProviderConfig } from "@/lib/settings";

const Body = z.object({ image: z.string().regex(/^data:image\/png;base64,/).max(5_000_000) });

const PROMPT = `This is a student's handwriting from a whiteboard. Write down exactly what it says, on one line.
Keep mistakes as they are: do not correct, solve or complete anything. Write equations plainly, like I = V/R = 3 mA.
If it is a sketch, describe it in a few words in square brackets, like [sketch: a block on a slope]. Output only that.`;

/** Read what the student wrote on the board. */
export async function POST(req: Request) {
  const body = Body.safeParse(await req.json().catch(() => null));
  if (!body.success) return jsonError("Write something on the board first.");
  try {
    const text = await chat(
      getProviderConfig(getDb()),
      [{ role: "user", content: [{ type: "text", text: PROMPT }, { type: "image_url", image_url: { url: body.data.image } }] }],
      { vision: true, temperature: 0, signal: req.signal },
    );
    return Response.json({ text: text.replace(/\s+/g, " ").trim().slice(0, 1000) });
  } catch (e) {
    return jsonError(`Could not read your handwriting (${(e as Error).message}). Type it instead, or choose a vision model in Settings.`, 500);
  }
}
