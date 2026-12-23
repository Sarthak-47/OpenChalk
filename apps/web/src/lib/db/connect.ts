import { mkdirSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

/** Open the library file. The website uses connect.web.ts instead. */
export function connect(file?: string): DatabaseSync {
  const target = file ?? path.join(process.env.OPENCHALK_DATA_DIR ?? path.resolve(process.cwd(), "data"), "openchalk.db");
  if (target !== ":memory:") mkdirSync(path.dirname(target), { recursive: true });
  return new DatabaseSync(target);
}
