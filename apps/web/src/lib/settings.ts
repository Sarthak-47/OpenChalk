import type { DatabaseSync } from "node:sqlite";
import { FIRST_CHOICE } from "./edition";
import { getSetting, setSetting } from "./db";
import { withCancel } from "./llm/cancel";
import { ProviderConfig } from "./llm/providers";
import { canSeal, isSealed, seal, unseal } from "./secret";

export const DEFAULT_PROVIDER: ProviderConfig = FIRST_CHOICE;

export function getProviderConfig(db: DatabaseSync, signal?: AbortSignal): ProviderConfig {
  const stored = getSetting<ProviderConfig>(db, "provider");
  const parsed = stored ? ProviderConfig.safeParse(stored) : null;
  if (!parsed?.success) return withCancel(DEFAULT_PROVIDER, signal);
  const cfg = parsed.data;
  if (!cfg.apiKey) return withCancel(cfg, signal);
  // Saved before the desktop app, and still readable in the file: seal it and wipe the old copy.
  if (canSeal() && !isSealed(cfg.apiKey)) {
    db.exec("PRAGMA secure_delete = ON");
    saveProviderConfig(db, cfg);
    db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
  }
  return withCancel({ ...cfg, apiKey: unseal(cfg.apiKey) }, signal);
}

export function saveProviderConfig(db: DatabaseSync, cfg: ProviderConfig): void {
  const next = ProviderConfig.parse(cfg);
  setSetting(db, "provider", { ...next, apiKey: next.apiKey && seal(next.apiKey) });
}

/** The config as the browser may see it: the key is masked, never sent back. */
export function publicProviderConfig(cfg: ProviderConfig) {
  return { ...cfg, apiKey: undefined, hasKey: Boolean(cfg.apiKey) };
}

export function engineUrl(): string {
  return (process.env.OPENCHALK_ENGINE_URL ?? "http://localhost:8765").replace(/\/+$/, "");
}
