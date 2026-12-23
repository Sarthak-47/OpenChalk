import Anthropic from "@anthropic-ai/sdk";
import { transformJSONSchema } from "@anthropic-ai/sdk/lib/transform-json-schema";
import { ModelError } from "./errors";
import type { CallOpts, ChatMessage, ContentPart } from "./providers";

/**
 * Claude via Anthropic's official SDK (bring your own key).
 * Where the model has it, server-side fallback is on: if a request is declined
 * by a safety classifier, the API retries it on a suitable model instead of failing.
 */

const BETAS = ["server-side-fallback-2026-07-01"] as const;
const hasFallback = (model: string) => /^claude-(fable-5|opus-5|sonnet-5-[5-9])/.test(model);
/** Models before these return an error for "effort". */
const hasEffort = (model: string) => !/^claude-(3|haiku-4|sonnet-4-5|sonnet-4-2|opus-4-[01])/.test(model);

type ImageMedia = "image/jpeg" | "image/png" | "image/gif" | "image/webp";

function toBlocks(content: string | ContentPart[]) {
  if (typeof content === "string") return content;
  return content.map((p) => {
    if (p.type === "text") return { type: "text" as const, text: p.text };
    const m = p.image_url.url.match(/^data:(image\/[a-z]+);base64,(.*)$/);
    if (!m) throw new Error("Claude needs images as base64 data URLs.");
    return { type: "image" as const, source: { type: "base64" as const, media_type: m[1] as ImageMedia, data: m[2] } };
  });
}

function split(messages: ChatMessage[]) {
  const system = messages
    .filter((m) => m.role === "system")
    .map((m) => (typeof m.content === "string" ? m.content : m.content.map((p) => (p.type === "text" ? p.text : "")).join("\n")))
    .join("\n\n");
  const rest = messages
    .filter((m) => m.role !== "system")
    .map((m) => ({ role: m.role as "user" | "assistant", content: toBlocks(m.content) }));
  // Claude answers a user turn; it does not carry on an unfinished reply of its own.
  if (rest.at(-1)?.role !== "user") rest.push({ role: "user", content: "Go on." });
  return { system, messages: rest };
}

function client(apiKey: string) {
  // On the website the student's own key goes from their browser straight to Anthropic.
  return new Anthropic({ apiKey, dangerouslyAllowBrowser: typeof process === "undefined" });
}

function params(model: string, messages: ChatMessage[], opts: CallOpts, schema?: unknown) {
  const effort = hasEffort(model) ? { effort: opts.think ? ("medium" as const) : ("low" as const) } : {};
  const format = schema ? { format: { type: "json_schema" as const, schema: transformJSONSchema(schema as Parameters<typeof transformJSONSchema>[0]) as Record<string, unknown> } } : {};
  const { system, messages: msgs } = split(messages);
  return {
    model,
    max_tokens: 16000,
    ...(system ? { system } : {}),
    messages: msgs,
    output_config: { ...effort, ...format },
    ...(hasFallback(model) ? { betas: [...BETAS], fallbacks: "default" as const } : {}),
  };
}

function refusalError() {
  return new Error("Claude declined this request. Try rephrasing it, or switch provider in Settings.");
}

/** The SDK's errors, in words a student can act on. */
function plain(e: unknown): unknown {
  if (!(e instanceof Anthropic.APIError) || e instanceof Anthropic.APIUserAbortError) return e;
  if (e.status === 401) return new ModelError("Claude did not accept the API key. Check it in Settings.", 401);
  if (e.status === 429) return new ModelError("Claude says you have reached its limit for now. Try again later, or choose another model in Settings.", 429);
  if (!e.status) return new ModelError("Cannot reach Claude. Check your internet connection.", 0);
  return new ModelError(`Claude returned an error (${e.status}). ${e.message.slice(0, 300)}`, e.status);
}

export async function* claudeStream(apiKey: string, model: string, messages: ChatMessage[], opts: CallOpts = {}, schema?: unknown) {
  try {
    const stream = client(apiKey).beta.messages.stream(params(model, messages, opts, schema), { signal: opts.signal, maxRetries: opts.patient ? 5 : 1 });
    for await (const event of stream) {
      if (event.type === "content_block_delta" && event.delta.type === "text_delta") yield event.delta.text;
    }
    const { stop_reason } = await stream.finalMessage();
    if (stop_reason === "refusal") throw refusalError();
    if (stop_reason === "max_tokens" || stop_reason === "model_context_window_exceeded") throw new Error("The model ran out of room before it finished. Try a smaller topic.");
  } catch (e) {
    throw plain(e);
  }
}

export async function claudeComplete(apiKey: string, model: string, messages: ChatMessage[], opts: CallOpts = {}, schema?: unknown) {
  let text = "";
  for await (const delta of claudeStream(apiKey, model, messages, opts, schema)) text += delta;
  return text;
}
