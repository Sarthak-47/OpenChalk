import type { DatabaseSync } from "node:sqlite";
import { FIRST_CHOICE } from "./edition";
import { getSetting, setSetting } from "./db";
import { withCancel } from "./llm/cancel";
import { ProviderConfig } from "./llm/providers";

export const DEFAULT_PROVIDER: ProviderConfig = FIRST_CHOICE;

export function getProviderConfig(db: DatabaseSync, signal?: AbortSignal): ProviderConfig {
  const stored = getSetting<ProviderConfig>(db, "provider");
  const parsed = stored ? ProviderConfig.safeParse(stored) : null;
  return withCancel(parsed?.success ? parsed.data : DEFAULT_PROVIDER, signal);
}

export function saveProviderConfig(db: DatabaseSync, cfg: ProviderConfig): void {
  setSetting(db, "provider", ProviderConfig.parse(cfg));
}

/** The config as the browser may see it: the key is masked, never sent back. */
export function publicProviderConfig(cfg: ProviderConfig) {
  return { ...cfg, apiKey: undefined, hasKey: Boolean(cfg.apiKey) };
}

export function engineUrl(): string {
  return (process.env.OPENCHALK_ENGINE_URL ?? "http://localhost:8765").replace(/\/+$/, "");
}
