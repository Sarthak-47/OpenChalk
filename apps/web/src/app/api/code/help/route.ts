import { z } from "zod";
import { helpMessages } from "@/lib/code/help";
import { problemById } from "@/lib/code/problems";
import { isSql } from "@/lib/code/sql";
import { getDb } from "@/lib/db";
import { jsonError, textStream } from "@/lib/http";
import { chatStream } from "@/lib/llm/providers";
import { getProviderConfig } from "@/lib/settings";

const Body = z.object({
  id: z.string().max(80),
  kind: z.enum(["wrong", "step", "explain", "ask"]),
  code: z.string().min(1).max(20_000),
  facts: z.string().max(8_000).optional(),
  question: z.string().max(2_000).optional(),
});

/** The tutor on a program. Streams plain text. */
export async function POST(req: Request) {
  const body = Body.safeParse(await req.json().catch(() => null));
  if (!body.success) return jsonError("Write some code first. Very long programs cannot be sent.");
  const { id, ...rest } = body.data;
  const problem = problemById(id);
  return textStream(chatStream(getProviderConfig(getDb()), helpMessages({ ...rest, problem, sql: isSql(id, problem) }), { signal: req.signal, temperature: 0.2, maxTokens: 900 }));
}
