import type { ProviderId } from "./llm/catalog";

/** What differs between the app and the website (edition.web.ts). */
export const WEBSITE: boolean = false;
/** Where a student's work is kept, as it is said in a sentence. */
export const HERE: string = "on this computer";
export const FIRST_CHOICE: { provider: ProviderId; model: string } = { provider: "ollama", model: process.env.OPENCHALK_MODEL ?? "qwen3.5:9b" };
/** Local models need the app: a website may not reach into the student's own computer. */
export const OFFERED: ProviderId[] = ["ollama", "lmstudio", "openai", "anthropic", "openrouter", "groq"];
