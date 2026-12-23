import Anthropic from "@anthropic-ai/sdk";
import type { ChatMessage, ContentPart } from "./providers";

/**
 * Claude via Anthropic's official SDK (bring your own key).
 * Server-side fallback is on: if a request is declined by a safety
 * classifier, the API retries it on a suitable model instead of failing.
 */

export const DEFAULT_CLAUDE_MODEL = "claude-opus-5-5";
const BETAS = ["server-side-fallback-2026-07-01"] as const;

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
  return { system, messages: rest };
}

function client(apiKey: string) {
  // On the website the student's own key goes from their browser straight to Anthropic.
  return new Anthropic({ apiKey, dangerouslyAllowBrowser: typeof process === "undefined" });
}

function params(model: string, messages: ChatMessage[]) {
  const { system, messages: msgs } = split(messages);
  return {
    model,
    max_tokens: 16000,
    ...(system ? { system } : {}),
    messages: msgs,
    output_config: { effort: "medium" as const },
    betas: [...BETAS],
    fallbacks: "default" as const,
  };
}

function refusalError() {
  return new Error("Claude declined this request. Try rephrasing it, or switch provider in Settings.");
}

export async function* claudeStream(apiKey: string, model: string, messages: ChatMessage[], signal?: AbortSignal) {
  const stream = client(apiKey).beta.messages.stream(params(model, messages), { signal });
  for await (const event of stream) {
    if (event.type === "content_block_delta" && event.delta.type === "text_delta") yield event.delta.text;
  }
  const final = await stream.finalMessage();
  if (final.stop_reason === "refusal") throw refusalError();
}

export async function claudeComplete(apiKey: string, model: string, messages: ChatMessage[], signal?: AbortSignal) {
  let text = "";
  for await (const delta of claudeStream(apiKey, model, messages, signal)) text += delta;
  return text;
}
