import { cancelSignal } from "./cancel";
import { z } from "zod";
import { claudeComplete, claudeStream } from "./anthropic";
import { parseModelJson } from "./json";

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

export function resolveBaseUrl(cfg: ProviderConfig): string {
  // In Docker the local servers are on the host, so compose says where.
  const env = cfg.provider === "ollama" ? process.env.OLLAMA_BASE_URL : cfg.provider === "lmstudio" ? process.env.LMSTUDIO_BASE_URL : undefined;
  return (cfg.baseUrl || env || PROVIDERS[cfg.provider].baseUrl).replace(/\/+$/, "");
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

async function post(url: string, body: unknown, parsed: ProviderConfig, model: string, opts: CallOpts): Promise<Response> {
  const name = PROVIDERS[parsed.provider].label.replace(" (local)", "");
  const res = await (opts.fetchImpl ?? fetch)(url, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(parsed.apiKey ? { authorization: `Bearer ${parsed.apiKey}` } : {}),
    },
    body: JSON.stringify(body),
    signal: opts.signal,
  }).catch((e: Error) => {
    if (e.name === "AbortError" || e.name === "TimeoutError") throw e;
    throw new Error(`Cannot reach ${name} at ${resolveBaseUrl(parsed)}. ${PROVIDERS[parsed.provider].needsKey ? "Check your internet connection" : `Start ${name}`}, or choose another model in Settings.`);
  });
  if (res.ok) return res;
  const detail = (await res.text().catch(() => "")).slice(0, 300);
  if (res.status === 404 && parsed.provider === "ollama") throw new Error(`The model ${model} is not installed in Ollama. Run "ollama pull ${model}" in a terminal, or choose another model in Settings.`);
  if (res.status === 401 || res.status === 403) throw new Error(`${name} did not accept the API key. Check it in Settings.`);
  if (res.status === 429) throw new Error(`${name} says you have reached its limit for now. Wait a minute, or choose another model in Settings.`);
  throw new Error(`${name} returned an error (${res.status}). ${detail}`);
}

async function* linesOf(res: Response): AsyncGenerator<string> {
  if (!res.body) throw new Error("The model sent an empty reply.");
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buf = "";
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += value;
      const lines = buf.split("\n");
      buf = lines.pop() ?? "";
      yield* lines;
    }
    if (buf.trim()) yield buf;
  } finally {
    // Stops the model too when the reader walks away.
    await reader.cancel().catch(() => {});
  }
}

const CUT_OFF = "The model ran out of room before it finished. Try a smaller topic, or a model with a longer context.";

/**
 * How much text a local model can hold at once. Ollama's own default is 4096
 * tokens, less than one passage of notes plus an answer: it then drops the
 * beginning of the prompt or cuts the reply short, without saying so.
 */
const localContext = () => Number(process.env.OPENCHALK_NUM_CTX) || 16_384;

/** Ollama's own chat API. The OpenAI-style one cannot set the context size. */
async function* ollamaDeltas(cfg: ProviderConfig, messages: ChatMessage[], opts: CallOpts, schema?: unknown): AsyncGenerator<string> {
  const { parsed, model } = prepare(cfg, opts);
  const body = {
    model,
    stream: true,
    think: opts.think ? parsed.thinkEffort !== "none" : false,
    ...(schema ? { format: schema } : {}),
    options: { num_ctx: localContext(), temperature: opts.temperature ?? 0.3 },
    messages: messages.map((m) =>
      typeof m.content === "string"
        ? m
        : {
            role: m.role,
            content: m.content.map((p) => (p.type === "text" ? p.text : "")).join("\n").trim(),
            images: m.content.flatMap((p) => (p.type === "image_url" ? [p.image_url.url.replace(/^data:[^,]*,/, "")] : [])),
          },
    ),
  };
  const url = `${resolveBaseUrl(parsed).replace(/\/v1$/, "")}/api/chat`;
  const res = await post(url, body, parsed, model, opts).catch((e: Error) => {
    // A model without a thinking mode answers straight away instead.
    if (body.think && /think/i.test(e.message)) return post(url, { ...body, think: false }, parsed, model, opts);
    throw e;
  });
  for await (const line of linesOf(res)) {
    if (!line.trim()) continue;
    const m = JSON.parse(line) as { message?: { content?: string }; error?: string; done_reason?: string };
    if (m.error) throw new Error(`Ollama: ${m.error}`);
    if (m.message?.content) yield m.message.content;
    if (m.done_reason === "length") throw new Error(CUT_OFF);
  }
}

async function* openAiDeltas(cfg: ProviderConfig, messages: ChatMessage[], opts: CallOpts, extra: Record<string, unknown> = {}): AsyncGenerator<string> {
  const { parsed, model } = prepare(cfg, opts);
  const res = await post(`${resolveBaseUrl(parsed)}/chat/completions`, { model, messages, stream: true, temperature: opts.temperature ?? 0.3, ...extra }, parsed, model, opts);
  for await (const line of linesOf(res)) {
    if (!line.startsWith("data:")) continue;
    const data = line.slice(5).trim();
    if (!data || data === "[DONE]") continue;
    let choice: { delta?: { content?: string }; finish_reason?: string } | undefined;
    try {
      choice = JSON.parse(data).choices?.[0];
    } catch {
      continue; // keep-alive or partial line
    }
    if (choice?.delta?.content) yield choice.delta.content;
    if (choice?.finish_reason === "length") throw new Error(CUT_OFF);
  }
}

/** The whole reply. Always streamed underneath, so a slow model never times out. */
async function completeRaw(cfg: ProviderConfig, messages: ChatMessage[], opts: CallOpts, schema?: unknown) {
  opts = { ...opts, signal: opts.signal ?? cancelSignal(cfg) };
  if (cfg.provider === "anthropic") {
    const { parsed, model } = prepare(cfg, opts);
    return claudeComplete(parsed.apiKey!, model, messages, opts.signal);
  }
  const constrained = schema && (cfg.provider === "lmstudio" || cfg.provider === "openai");
  const deltas =
    cfg.provider === "ollama"
      ? ollamaDeltas(cfg, messages, opts, schema)
      : openAiDeltas(cfg, messages, opts, constrained ? { response_format: { type: "json_schema", json_schema: { name: "output", schema, strict: false } } } : {});
  let out = "";
  for await (const d of deltas) out += d;
  return out;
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
    return parseModelJson(cleaned);
  } catch {
    const start = cleaned.search(/[[{]/);
    const end = Math.max(cleaned.lastIndexOf("}"), cleaned.lastIndexOf("]"));
    if (start >= 0 && end > start) return parseModelJson(cleaned.slice(start, end + 1));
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
  const withSchema: ChatMessage[] = [
    ...messages,
    { role: "system", content: `Reply with JSON only, matching this JSON Schema:\n${JSON.stringify(jsonSchema)}` },
  ];
  let convo = withSchema;
  let lastError = "";
  for (let attempt = 0; attempt < 2; attempt++) {
    // A long reasoning run can end without any JSON; retry without thinking.
    const raw = await completeRaw(cfg, convo, attempt > 0 && lastError.includes("no JSON") ? { ...opts, think: false } : opts, jsonSchema);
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

/** Stream text deltas. Thinking blocks are filtered out. */
export function chatStream(cfg: ProviderConfig, messages: ChatMessage[], opts: CallOpts = {}): AsyncGenerator<string> {
  opts = { ...opts, signal: opts.signal ?? cancelSignal(cfg) };
  if (cfg.provider === "anthropic") {
    const { parsed, model } = prepare(cfg, opts);
    return claudeStream(parsed.apiKey!, model, messages, opts.signal);
  }
  return filterThinking(cfg.provider === "ollama" ? ollamaDeltas(cfg, messages, opts) : openAiDeltas(cfg, messages, opts));
}

/** Models installed in a local Ollama, for the Settings picker. */
export async function listOllamaModels(baseUrl?: string): Promise<string[]> {
  const root = resolveBaseUrl({ provider: "ollama", model: "x", baseUrl }).replace(/\/v1\/?$/, "");
  const res = await fetch(`${root}/api/tags`, { signal: AbortSignal.timeout(3000) });
  if (!res.ok) return [];
  const body = (await res.json()) as { models?: { name: string }[] };
  return (body.models ?? []).map((m) => m.name);
}
