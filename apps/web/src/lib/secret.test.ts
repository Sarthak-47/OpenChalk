import { randomBytes } from "node:crypto";
import { afterEach, expect, it } from "vitest";
import { openDb, getSetting, setSetting } from "./db";
import { seal, unseal } from "./secret";
import { getProviderConfig, saveProviderConfig } from "./settings";

const KEY = randomBytes(32).toString("base64");
afterEach(() => { delete process.env.OPENCHALK_KEY; });
const cfg = { provider: "groq", model: "m", apiKey: "test-key-123" } as const;
const raw = (db: ReturnType<typeof openDb>) => JSON.stringify(getSetting(db, "provider"));

it("leaves keys as they are without the desktop app", () => {
  const db = openDb(":memory:");
  saveProviderConfig(db, cfg);
  expect(raw(db)).toContain("test-key-123");
  expect(getProviderConfig(db).apiKey).toBe("test-key-123");
});
it("seals a key, and seals an old plain one on first read", () => {
  const db = openDb(":memory:");
  setSetting(db, "provider", cfg);
  process.env.OPENCHALK_KEY = KEY;
  expect(getProviderConfig(db).apiKey).toBe("test-key-123");
  expect(raw(db)).not.toContain("test-key-123");
  expect(getProviderConfig(db).apiKey).toBe("test-key-123");
});
it("asks again on another computer, and notices tampering", () => {
  const db = openDb(":memory:");
  process.env.OPENCHALK_KEY = KEY;
  saveProviderConfig(db, cfg);
  const s = seal("x");
  process.env.OPENCHALK_KEY = randomBytes(32).toString("base64");
  expect(getProviderConfig(db)).toMatchObject({ provider: "groq", model: "m", apiKey: undefined });
  expect(unseal(s)).toBeUndefined();
});
