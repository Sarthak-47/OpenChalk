import { z } from "zod";
import { claudeComplete, claudeStream } from "./anthropic";

/**
 * One interface for every model source. Local (Ollama, LM Studio) and most
 * cloud providers speak the OpenAI-compatible chat API, so a single client
 * covers them; Claude goes through Anthropic's SDK. Users pick a provider and
 * paste a key in Settings; OpenChalk never pays for compute.
 */

export const PROVIDERS = {
  ollama: { label: "Ollama (local)", baseUrl: "http://localhost:11434/v1", needsKey: false },
  lmstudio: { label: "LM Studio (local)", baseUrl: "http://localhost:1234/v1", needsKey: false },
  groq: { label: "Groq", baseUrl: "https://api.groq.com/openai/v1", needsKey: true },
  openrouter: { label: "OpenRouter", baseUrl: "https://openrouter.ai/api/v1", needsKey: true },
  gemini: { label: "Google Gemini", baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai", needsKey: true },
  openai: { label: "OpenAI", baseUrl: "https://api.openai.com/v1", needsKey: true },
  anthropic: { label: "Anthropic Claude", baseUrl: "https://api.anthropic.com", needsKey: true },
} as const;

export type ProviderId = keyof typeof PROVIDERS;

export const ProviderConfig = z.object({
  provider: z.enum(Object.keys(PROVIDERS) as [ProviderId, ...ProviderId[]]),
  model: z.string().min(1),
  /** Optional separate model for images (handwriting, photos of problems). */
  visionModel: z.string().optional(),
  /** Optional separate model for grading written answers (needs to be consistent and fair). */
  gradingModel: z.string().optional(),
  apiKey: z.string().optional(),
  baseUrl: z.url().optional(),
  /**
   * How much a local reasoning model thinks when grading and repairing Solve steps.
   * (Ollama treats "low" like "medium" for Qwen, so only off/medium/high are offered.)
   */
  thinkEffort: z.enum(["none", "medium", "high"]).optional(),
});
export type ProviderConfig = z.infer<typeof ProviderConfig>;

export type ContentPart = { type: "text"; text: string } | { type: "image_url"; image_url: { url: string } };

export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string | ContentPart[];
}

export interface CallOpts {
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
  /** Use the vision model if one is configured. */
  vision?: boolean;
  temperature?: number;
  /** Let reasoning models think first. Slower; off by default on local models. */
  think?: boolean;
}

const ChatResponse = z.object({
  choices: z.array(z.object({ message: z.object({ content: z.string().nullable() }) })).min(1),
});

export function resolveBaseUrl(cfg: ProviderConfig): string {
  return (cfg.baseUrl ?? PROVIDERS[cfg.provider].baseUrl).replace(/\/+$/, "");
}

/** Reasoning models may inline their thinking; students never see it. */
export function stripThinking(text: string): string {
  return text.replace(/<think>[\s\S]*?<\/think>/g, "").trim();
}

function prepare(cfg: ProviderConfig, opts: CallOpts) {
  const parsed = ProviderConfig.parse(cfg);
  if (PROVIDERS[parsed.provider].needsKey && !parsed.apiKey) {
    throw new Error(`${PROVIDERS[parsed.provider].label} needs an API key. Add one in Settings.`);
  }
  const model = opts.vision && parsed.visionModel ? parsed.visionModel : parsed.model;
  return { parsed, model };
}

function request(cfg: ProviderConfig, messages: ChatMessage[], opts: CallOpts, extra: Record<string, unknown>) {
  const { parsed, model } = prepare(cfg, opts);
  return (opts.fetchImpl ?? fetch)(`${resolveBaseUrl(parsed)}/chat/completions`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(parsed.apiKey ? { authorization: `Bearer ${parsed.apiKey}` } : {}),
    },
    body: JSON.stringify({
      model,
      messages,
      temperature: opts.temperature ?? 0.3,
      ...(parsed.provider === "ollama" ? { reasoning_effort: opts.think ? (parsed.thinkEffort ?? "medium") : "none" } : {}),
      ...extra,
    }),
    signal: opts.signal,
  });
}

async function completeRaw(cfg: ProviderConfig, messages: ChatMessage[], opts: CallOpts, extra: Record<string, unknown> = {}) {
  if (cfg.provider === "anthropic") {
    const { parsed, model } = prepare(cfg, opts);
    return claudeComplete(parsed.apiKey!, model, messages, opts.signal);
  }
  const res = await request(cfg, messages, opts, extra);
  if (!res.ok) throw new Error(`Model call failed: ${res.status} ${await res.text()}`);
  return ChatResponse.parse(await res.json()).choices[0].message.content ?? "";
}

export async function chat(cfg: ProviderConfig, messages: ChatMessage[], opts: CallOpts = {}): Promise<string> {
  return stripThinking(await completeRaw(cfg, messages, opts));
}

/** Pull the first JSON value out of a reply that may wrap it in prose or fences. */
export function extractJson(text: string): unknown {
  const cleaned = stripThinking(text)
    .replace(/^```(?:json)?\s*/, "")
    .replace(/\s*```\s*$/, "");
  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.search(/[[{]/);
    const end = Math.max(cleaned.lastIndexOf("}"), cleaned.lastIndexOf("]"));
    if (start >= 0 && end > start) return JSON.parse(cleaned.slice(start, end + 1));
    throw new Error("Model reply had no JSON.");
  }
}

/**
 * Chat with a JSON schema. Asks the server to constrain output when it can,
 * then validates with zod and retries once with the validation error.
 */
export async function chatJson<T>(
  cfg: ProviderConfig,
  messages: ChatMessage[],
  schema: z.ZodType<T>,
  opts: CallOpts = {},
): Promise<T> {
  const jsonSchema = z.toJSONSchema(schema);
  const extra =
    cfg.provider === "ollama" || cfg.provider === "lmstudio" || cfg.provider === "openai"
      ? { response_format: { type: "json_schema", json_schema: { name: "output", schema: jsonSchema, strict: false } } }
      : {};
  const withSchema: ChatMessage[] = [
    ...messages,
    { role: "system", content: `Reply with JSON only, matching this JSON Schema:\n${JSON.stringify(jsonSchema)}` },
  ];
  let convo = withSchema;
  let lastError = "";
  for (let attempt = 0; attempt < 2; attempt++) {
    // A long reasoning run can end without any JSON; retry without thinking.
    const raw = await completeRaw(cfg, convo, attempt > 0 && lastError.includes("no JSON") ? { ...opts, think: false } : opts, extra);
    try {
      const result = schema.safeParse(extractJson(raw));
      if (result.success) return result.data;
      lastError = z.prettifyError(result.error);
    } catch (e) {
      lastError = (e as Error).message;
    }
    convo = [
      ...withSchema,
      { role: "assistant", content: raw },
      { role: "user", content: `That JSON was invalid:\n${lastError}\nReply with corrected JSON only.` },
    ];
  }
  throw new Error(`Model did not return valid JSON: ${lastError}`);
}

/** Drop <think>…</think> spans from a stream of text deltas. */
export async function* filterThinking(deltas: AsyncIterable<string>): AsyncGenerator<string> {
  let inThink = false;
  let pending = "";
  for await (const d of deltas) {
    pending += d;
    for (;;) {
      if (inThink) {
        const end = pending.indexOf("</think>");
        if (end < 0) {
          pending = pending.slice(-8);
          break;
        }
        pending = pending.slice(end + 8);
        inThink = false;
      } else {
        const start = pending.indexOf("<think>");
        if (start < 0) {
          // Hold back a possible partial "<think" tag at the end.
          const safe = pending.length - 7;
          if (safe > 0) {
            yield pending.slice(0, safe);
            pending = pending.slice(safe);
          }
          break;
        }
        if (start > 0) yield pending.slice(0, start);
        pending = pending.slice(start + 7);
        inThink = true;
      }
    }
  }
  if (!inThink && pending) yield pending;
}

async function* openAiDeltas(cfg: ProviderConfig, messages: ChatMessage[], opts: CallOpts): AsyncGenerator<string> {
  const res = await request(cfg, messages, opts, { stream: true });
  if (!res.ok || !res.body) throw new Error(`Model call failed: ${res.status} ${await res.text()}`);
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buf = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += value;
    const lines = buf.split("\n");
    buf = lines.pop() ?? "";
    for (const line of lines) {
      if (!line.startsWith("data:")) continue;
      const data = line.slice(5).trim();
      if (!data || data === "[DONE]") continue;
      try {
        const delta = JSON.parse(data).choices?.[0]?.delta?.content;
        if (delta) yield delta as string;
      } catch {
        /* keep-alive or partial line */
      }
    }
  }
}

/** Stream text deltas. Thinking blocks are filtered out. */
export function chatStream(cfg: ProviderConfig, messages: ChatMessage[], opts: CallOpts = {}): AsyncGenerator<string> {
  if (cfg.provider === "anthropic") {
    const { parsed, model } = prepare(cfg, opts);
    return claudeStream(parsed.apiKey!, model, messages, opts.signal);
  }
  return filterThinking(openAiDeltas(cfg, messages, opts));
}

/** Models installed in a local Ollama, for the Settings picker. */
export async function listOllamaModels(baseUrl = "http://localhost:11434"): Promise<string[]> {
  const root = baseUrl.replace(/\/v1\/?$/, "");
  const res = await fetch(`${root}/api/tags`, { signal: AbortSignal.timeout(3000) });
  if (!res.ok) return [];
  const body = (await res.json()) as { models?: { name: string }[] };
  return (body.models ?? []).map((m) => m.name);
}
