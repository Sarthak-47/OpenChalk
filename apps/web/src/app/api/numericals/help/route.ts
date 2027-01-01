import { z } from "zod";
import { getDb } from "@/lib/db";
import { drillById } from "@/lib/drills";
import { helpMessages } from "@/lib/drills/help";
import { jsonError, textStream } from "@/lib/http";
import { chatStream } from "@/lib/llm/providers";
import { getProviderConfig } from "@/lib/settings";

const Body = z.object({
  drill: z.string().max(80),
  level: z.union([z.literal(1), z.literal(2), z.literal(3)]),
  number: z.number().int().min(1).max(1e9),
  kind: z.enum(["wrong", "step", "ask"]),
  typed: z.array(z.string().max(500)).max(12).optional(),
  step: z.number().int().min(0).max(60).optional(),
  question: z.string().min(1).max(2_000).optional(),
});

/** The tutor on a numerical. Streams plain text. */
export async function POST(req: Request) {
  const body = Body.safeParse(await req.json().catch(() => null));
  const drill = body.success && drillById(body.data.drill);
  if (!body.success || !drill) return jsonError("This question could not be sent. Reload the page and try again.");
  return textStream(chatStream(getProviderConfig(getDb()), helpMessages({ ...body.data, drill }), { signal: req.signal, temperature: 0.2, maxTokens: 700 }));
}
