import { cancelSignal } from "./cancel";
import { z } from "zod";
import { claudeComplete, claudeStream } from "./anthropic";
import { PROVIDERS, type ProviderId } from "./catalog";
import { ModelError, pauseFor, sleep } from "./errors";
import { parseModelJson } from "./json";

/**
 * One interface for every model source. Local (Ollama, LM Studio) and most
 * cloud providers speak the OpenAI-compatible chat API, so a single client
 * covers them; Claude goes through Anthropic's SDK. Users pick a provider and
 * paste a key in Settings; OpenChalk never pays for compute.
 */

export { PROVIDERS, type ProviderId };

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
  /** The student said they are under 18. Only asked, and only used, for online models. */
  under18: z.boolean().optional(),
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
  /** Nobody is watching the words arrive, so a busy provider may be waited for. */
  patient?: boolean;
  /** Ends a reply that goes on and on. Small local models can list things for minutes; the services stop by themselves. */
  maxTokens?: number;
  /** Let reasoning models think first. Slower; off by default on local models. */
  think?: boolean;
  /** Letters a local model may think for before it has to answer from what it has. */
  thinkFor?: number;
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

/** Ask again when an online provider is busy: a couple of seconds for a live reply, longer for background work. */
async function post(url: string, body: unknown, parsed: ProviderConfig, model: string, opts: CallOpts): Promise<Response> {
  for (let tries = 0; ; tries++) {
    try {
      return await postOnce(url, body, parsed, model, opts);
    } catch (e) {
      const ms = PROVIDERS[parsed.provider].needsKey ? pauseFor(e, tries, opts.patient) : null;
      if (ms === null) throw e;
      await sleep(ms, opts.signal);
    }
  }
}

async function postOnce(url: string, body: unknown, parsed: ProviderConfig, model: string, opts: CallOpts): Promise<Response> {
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
  const wait = Number(res.headers.get("retry-after")) || undefined;
  if (res.status === 401) throw new ModelError(`${name} did not accept the API key. Check it in Settings.`, 401);
  if (res.status === 403) throw new ModelError(`${name} refused this request. ${detail}`, 403);
  // Some services say 429 for an empty account too. Waiting does not fill it.
  if (res.status === 402 || (res.status === 429 && /insufficient_quota|billing|out of credit|credit balance/i.test(detail))) throw new ModelError(`Your ${name} account has no credit left. Add some there, or choose another model in Settings.`, 402);
  if (res.status === 429) throw new ModelError(`${name} says you have reached its limit for now. Try again later, or choose another model in Settings.`, 429, wait);
  throw new ModelError(`${name} returned an error (${res.status}). ${detail}`, res.status, wait);
}

async function* linesOf(res: Response, cfg: ProviderConfig): AsyncGenerator<string> {
  if (!res.body) throw new Error("The model sent an empty reply.");
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buf = "";
  try {
    for (;;) {
      const { value, done } = await reader.read().catch((e: Error) => {
        if (e.name === "AbortError" || e.name === "TimeoutError") throw e;
        const { label, needsKey } = PROVIDERS[cfg.provider];
        const name = label.replace(" (local)", "");
        throw new Error(`The connection to ${name} was lost before the answer was finished. ${needsKey ? "Check your internet connection" : `Check that ${name} is still running`}, then try again.`);
      });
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

export const CUT_OFF = "The model ran out of room before it finished. Try a smaller topic, or a model with a longer context.";

/** Room for the reply, in tokens, when the caller sets none. */
const REPLY = 4096;
const THINK_FOR = 7000;

/**
 * How much text a local model can hold at once. Ollama's own default is 4096
 * tokens, less than one passage of notes plus an answer: it then drops the
 * beginning of the prompt or cuts the reply short, without saying so. But the
 * room is taken from the graphics card: with 16k a 9B model no longer fits in
 * 8 GB and writes a quarter slower (34 instead of 43 tokens a second). So 12k,
 * and more only for a prompt that needs it, as every change loads the model again.
 */
export function localContext(messages: ChatMessage[], opts: CallOpts): number {
  const fixed = Number(process.env.OPENCHALK_NUM_CTX);
  if (fixed) return fixed;
  let tokens = opts.maxTokens ?? REPLY;
  if (opts.think) tokens += (opts.thinkFor ?? THINK_FOR) / 3;
  for (const m of messages)
    for (const p of typeof m.content === "string" ? [{ type: "text" as const, text: m.content }] : m.content)
      // Three letters a token is right for formulas and JSON; other scripts take about one a letter.
      tokens += p.type === "text" ? p.text.length / 3 + (p.text.match(/[^\u0000-\u02ff]/g)?.length ?? 0) / 2 : 1500;
  return tokens <= 12_288 ? 12_288 : tokens <= 16_384 ? 16_384 : 24_576;
}

/** Ollama's own chat API. The OpenAI-style one cannot set the context size. */
async function* ollamaDeltas(cfg: ProviderConfig, messages: ChatMessage[], opts: CallOpts, schema?: unknown): AsyncGenerator<string> {
  const { parsed, model } = prepare(cfg, opts);
  const body = {
    model,
    stream: true,
    think: opts.think ? parsed.thinkEffort !== "none" : false,
    ...(schema ? { format: schema } : {}),
    options: { num_ctx: localContext(messages, opts), temperature: opts.temperature ?? 0.3, ...(opts.maxTokens && { num_predict: opts.maxTokens }) },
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
  let thoughts = "";
  let answering = false;
  let enough = false;
  for await (const line of linesOf(res, parsed)) {
    if (!line.trim()) continue;
    const m = JSON.parse(line) as { message?: { content?: string; thinking?: string }; error?: string; done_reason?: string };
    if (m.error) throw new Error(`Ollama: ${m.error}`);
    thoughts += m.message?.thinking ?? "";
    answering ||= Boolean(m.message?.content);
    // Small models go round in circles for minutes. What they have by now is what they will answer with.
    if (body.think && !answering && (thoughts.length > (opts.thinkFor ?? THINK_FOR) || m.done_reason === "length")) {
      enough = true;
      break;
    }
    if (m.message?.content) yield m.message.content;
    if (m.done_reason === "length") throw new Error(CUT_OFF);
  }
  // Only now: Ollama answers one request at a time, and leaving the loop is what ends the first.
  if (enough)
    yield* ollamaDeltas(
      cfg,
      [...messages, { role: "system", content: `Your notes so far, which nobody else sees:\n${thoughts}\n\nStop thinking now. Give the final reply, in the form asked for, from these notes.` }],
      { ...opts, think: false },
      schema,
    );
}

/** Each service has its own idea of temperature and of how to ask for less thinking. */
function habits(cfg: ProviderConfig, model: string, opts: CallOpts): Record<string, unknown> {
  const temperature = opts.temperature ?? 0.3;
  if (cfg.provider === "openai" && /^(gpt-[5-9]|o\d)/.test(model)) return /^gpt-(5\.[1-9]|[6-9])/.test(model) ? { reasoning_effort: opts.think ? "medium" : "none" } : {};
  if (/gpt-oss/.test(model) && cfg.provider === "groq") return { temperature, reasoning_effort: opts.think ? "medium" : "low" };
  return { temperature };
}

const YOUNG = "The student is under 18. Keep everything suitable for a school classroom. If they seem to be in distress or danger, tell them kindly to talk to an adult they trust or a local helpline.";
const suited = (cfg: ProviderConfig, messages: ChatMessage[]): ChatMessage[] =>
  cfg.under18 && PROVIDERS[cfg.provider].needsKey ? [{ role: "system", content: YOUNG }, ...messages] : messages;

async function* openAiDeltas(cfg: ProviderConfig, messages: ChatMessage[], opts: CallOpts, extra: Record<string, unknown> = {}): AsyncGenerator<string> {
  const { parsed, model } = prepare(cfg, opts);
  const body = { model, messages: suited(parsed, messages), stream: true, ...habits(parsed, model, opts), ...extra };
  const res = await post(`${resolveBaseUrl(parsed)}/chat/completions`, body, parsed, model, opts);
  if (!body.stream) {
    const { choices } = (await res.json()) as { choices?: { message?: { content?: string }; finish_reason?: string }[] };
    if (choices?.[0]?.finish_reason === "length") throw new Error(CUT_OFF);
    yield choices?.[0]?.message?.content ?? "";
    return;
  }
  for await (const line of linesOf(res, parsed)) {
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

async function completeOnce(cfg: ProviderConfig, messages: ChatMessage[], opts: CallOpts, schema?: unknown): Promise<string> {
  if (cfg.provider === "anthropic") {
    const { parsed, model } = prepare(cfg, opts);
    return claudeComplete(parsed.apiKey!, model, suited(parsed, messages), opts, schema);
  }
  const format = schema ? { response_format: { type: "json_schema", json_schema: { name: "output", schema, strict: false } } } : {};
  const deltas =
    cfg.provider === "ollama"
      ? ollamaDeltas(cfg, messages, opts, schema)
      : // Groq cannot stream a reply that is held to a schema.
        openAiDeltas(cfg, messages, opts, schema && cfg.provider === "groq" ? { ...format, stream: false } : format);
  let out = "";
  for await (const d of deltas) out += d;
  return out;
}

/** The whole reply. Streamed underneath wherever possible, so a slow model never times out. */
async function completeRaw(cfg: ProviderConfig, messages: ChatMessage[], opts: CallOpts, schema?: unknown) {
  opts = { ...opts, patient: opts.patient ?? true, signal: opts.signal ?? cancelSignal(cfg) };
  try {
    return await completeOnce(cfg, messages, opts, schema);
  } catch (e) {
    // Not every model can be held to a schema, and some reject a detail of one. The prompt still describes it.
    if (schema && e instanceof ModelError && (e.status === 400 || e.status === 422)) return completeOnce(cfg, messages, opts);
    throw e;
  }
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
    return claudeStream(parsed.apiKey!, model, suited(parsed, messages), opts);
  }
  return filterThinking(cfg.provider === "ollama" ? ollamaDeltas(cfg, messages, opts) : openAiDeltas(cfg, messages, opts));
}

/** Models installed in a local Ollama, for the Settings picker. */
export async function listOllamaModels(baseUrl?: string, waitMs = 3000): Promise<string[]> {
  const root = resolveBaseUrl({ provider: "ollama", model: "x", baseUrl }).replace(/\/v1\/?$/, "");
  const res = await fetch(`${root}/api/tags`, { signal: AbortSignal.timeout(waitMs) });
  if (!res.ok) return [];
  const body = (await res.json()) as { models?: { name: string }[] };
  return (body.models ?? []).map((m) => m.name);
}
