import { z } from "zod";

/**
 * One interface for every model source. Local (Ollama, LM Studio) and most
 * cloud providers speak the OpenAI-compatible chat API, so a single client
 * covers them. Users pick a provider and paste a key in the UI; OpenChalk
 * never pays for compute.
 */

export const PROVIDERS = {
  ollama: { label: "Ollama (local)", baseUrl: "http://localhost:11434/v1", needsKey: false },
  lmstudio: { label: "LM Studio (local)", baseUrl: "http://localhost:1234/v1", needsKey: false },
  groq: { label: "Groq", baseUrl: "https://api.groq.com/openai/v1", needsKey: true },
  openrouter: { label: "OpenRouter", baseUrl: "https://openrouter.ai/api/v1", needsKey: true },
  gemini: { label: "Google Gemini", baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai", needsKey: true },
  openai: { label: "OpenAI", baseUrl: "https://api.openai.com/v1", needsKey: true },
} as const;

export type ProviderId = keyof typeof PROVIDERS;

export const ProviderConfig = z.object({
  provider: z.enum(Object.keys(PROVIDERS) as [ProviderId, ...ProviderId[]]),
  model: z.string().min(1),
  apiKey: z.string().optional(),
  baseUrl: z.url().optional(),
});
export type ProviderConfig = z.infer<typeof ProviderConfig>;

export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

const ChatResponse = z.object({
  choices: z.array(z.object({ message: z.object({ content: z.string().nullable() }) })).min(1),
});

export function resolveBaseUrl(cfg: ProviderConfig): string {
  return (cfg.baseUrl ?? PROVIDERS[cfg.provider].baseUrl).replace(/\/+$/, "");
}

/** Non-streaming chat call. Streaming and the Claude client arrive with the tutor. */
export async function chat(
  cfg: ProviderConfig,
  messages: ChatMessage[],
  opts: { fetchImpl?: typeof fetch; signal?: AbortSignal } = {},
): Promise<string> {
  const parsed = ProviderConfig.parse(cfg);
  if (PROVIDERS[parsed.provider].needsKey && !parsed.apiKey) {
    throw new Error(`${PROVIDERS[parsed.provider].label} needs an API key.`);
  }
  const res = await (opts.fetchImpl ?? fetch)(`${resolveBaseUrl(parsed)}/chat/completions`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(parsed.apiKey ? { authorization: `Bearer ${parsed.apiKey}` } : {}),
    },
    body: JSON.stringify({ model: parsed.model, messages }),
    signal: opts.signal,
  });
  if (!res.ok) throw new Error(`Model call failed: ${res.status} ${await res.text()}`);
  const body = ChatResponse.parse(await res.json());
  return body.choices[0].message.content ?? "";
}
