/** Where an answer can come from. Shared by the server side and the Settings page, so it holds no code. */

interface Provider {
  label: string;
  /** How Settings describes it in the list. */
  choice: string;
  baseUrl: string;
  needsKey: boolean;
  /** Filled in when a student picks it. They can change it. */
  model: string;
  /** Where to make a key. */
  keyUrl?: string;
  /** What it costs and any catch, in a sentence. */
  note?: string;
  /** May someone under 18 use it, with a parent's permission? From each company's own terms, December 2026. */
  under18?: boolean;
}

export const PROVIDERS = {
  ollama: { label: "Ollama (local)", choice: "Ollama, on this computer", baseUrl: "http://localhost:11434/v1", needsKey: false, model: "" },
  lmstudio: { label: "LM Studio (local)", choice: "LM Studio, on this computer", baseUrl: "http://localhost:1234/v1", needsKey: false, model: "" },
  openai: {
    label: "OpenAI",
    choice: "OpenAI, with your key",
    baseUrl: "https://api.openai.com/v1",
    needsKey: true,
    model: "gpt-6-luna",
    keyUrl: "https://platform.openai.com/api-keys",
    note: "Pay as you go. With this small model, a lesson costs about one US cent.",
    under18: true,
  },
  anthropic: {
    label: "Anthropic Claude",
    choice: "Claude, with your key",
    baseUrl: "https://api.anthropic.com",
    needsKey: true,
    model: "claude-haiku-5-5",
    keyUrl: "https://platform.claude.com/settings/keys",
    note: "Pay as you go. With this small model, a lesson costs about one US cent. claude-opus-5-6 is stronger and costs much more.",
  },
  openrouter: {
    label: "OpenRouter",
    choice: "OpenRouter, sign in or use your key",
    baseUrl: "https://openrouter.ai/api/v1",
    needsKey: true,
    model: "nvidia/nemotron-3.5-super-vl:free",
    keyUrl: "https://openrouter.ai/settings/keys",
    note: "Models ending in :free cost nothing but allow only a few lessons a day. They change often, and some may train on what you send.",
  },
  groq: {
    label: "Groq",
    choice: "Groq, with your key",
    baseUrl: "https://api.groq.com/openai/v1",
    needsKey: true,
    model: "openai/gpt-oss-120b",
    keyUrl: "https://console.groq.com/keys",
    note: "Has a small free allowance: a few lessons a day. Long material is slow because of its limit per minute.",
  },
} as const satisfies Record<string, Provider>;

export type ProviderId = keyof typeof PROVIDERS;
export const providerInfo = (id: ProviderId): Provider => PROVIDERS[id];
