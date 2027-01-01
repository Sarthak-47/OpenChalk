import { postJson } from "../client";

/** Not randomUUID: a home server without https has none. */
export const newId = (kind: "" | "sql-" = "") => `own-${kind}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

/** Tells the Code page to play this program as soon as it opens. */
export const OPEN_WITH = "openchalk-code-open";

/** Keeps a program from elsewhere as one of the student's own. Gives the address of its page, where it starts to run. */
export async function keepProgram(code: string): Promise<string> {
  const id = newId();
  await postJson("/api/code", { id, code }, "PUT");
  try {
    sessionStorage.setItem(OPEN_WITH, id);
  } catch {
    /* it opens without playing */
  }
  return `/code/${id}`;
}
