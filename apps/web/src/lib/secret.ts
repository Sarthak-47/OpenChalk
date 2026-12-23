import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

/**
 * API keys in the database, sealed with a key the desktop app keeps in the
 * operating system's own store (Electron safeStorage) and hands over at start.
 * Without the desktop app there is no such key, and values stay as they are.
 */

const PREFIX = "sealed:v1:";

function dataKey(): Buffer | null {
  const key = Buffer.from(process.env.OPENCHALK_KEY ?? "", "base64");
  return key.length === 32 ? key : null;
}

export const isSealed = (value: string) => value.startsWith(PREFIX);
export const canSeal = () => dataKey() !== null;

export function seal(value: string): string {
  const key = dataKey();
  if (!key || isSealed(value)) return value;
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key, iv);
  const body = Buffer.concat([c.update(value, "utf8"), c.final()]);
  return PREFIX + Buffer.concat([iv, c.getAuthTag(), body]).toString("base64");
}

/** Undefined when it was sealed on another computer or account: the student pastes the key again. */
export function unseal(value: string): string | undefined {
  if (!isSealed(value)) return value;
  const key = dataKey();
  if (!key) return undefined;
  try {
    const raw = Buffer.from(value.slice(PREFIX.length), "base64");
    const d = createDecipheriv("aes-256-gcm", key, raw.subarray(0, 12));
    d.setAuthTag(raw.subarray(12, 28));
    return d.update(raw.subarray(28), undefined, "utf8") + d.final("utf8");
  } catch {
    return undefined;
  }
}
