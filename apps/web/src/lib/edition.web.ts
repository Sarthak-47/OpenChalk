import type { ProviderId } from "./llm/catalog";

export const WEBSITE: boolean = true;
export const HERE: string = "in this browser";
export const FIRST_CHOICE: { provider: ProviderId; model: string } = { provider: "openai", model: "gpt-6-luna" };
export const OFFERED: ProviderId[] = ["openai", "anthropic", "openrouter", "groq"];
