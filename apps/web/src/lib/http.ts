/** Server helpers for route handlers. */

/** The database's own words mean nothing to a student. */
export function plain(message: string): string {
  if (/disk is full|SQLITE_FULL|quota ?exceeded|ENOSPC|no space left/i.test(message)) return "There is no room left to save this. Free some space on this device, then try again. What was saved before is safe.";
  if (/malformed|not a database|SQLITE_CORRUPT|SQLITE_NOTADB/i.test(message)) return "Your library file is damaged, so this could not be read or saved. Restart OpenChalk to choose an earlier copy, or add a saved copy in Settings.";
  if (/readonly database|SQLITE_READONLY/i.test(message)) return "OpenChalk may not write to its library file. Check that the folder is not read-only.";
  if (/database is locked|SQLITE_BUSY/i.test(message)) return "The library is busy. Close other OpenChalk windows, then try again.";
  return message;
}

export function jsonError(message: string, status = 400): Response {
  return Response.json({ error: plain(message) }, { status });
}

/**
 * Stream newline-delimited JSON: progress lines while work runs, then a
 * final {"type":"done", ...} or {"type":"error", ...} line.
 */
export function ndjson(work: (send: (obj: unknown) => void, signal: AbortSignal) => Promise<unknown>, signal: AbortSignal): Response {
  const enc = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const send = (obj: unknown) => {
        try {
          controller.enqueue(enc.encode(JSON.stringify(obj) + "\n"));
        } catch {
          /* client went away */
        }
      };
      try {
        const result = await work(send, signal);
        send({ type: "done", result });
      } catch (e) {
        if (!signal.aborted) send({ type: "error", error: plain((e as Error).message) });
      } finally {
        try {
          controller.close();
        } catch {
          /* already closed */
        }
      }
    },
  });
  return new Response(stream, { headers: { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store" } });
}

/** Stream text. A failure before the first word is a proper error; the browser can keep what was typed. */
export async function textStream(gen: AsyncIterable<string>, onDone?: (full: string) => void): Promise<Response> {
  const enc = new TextEncoder();
  const it = gen[Symbol.asyncIterator]();
  let first: IteratorResult<string, unknown>;
  try {
    first = await it.next();
  } catch (e) {
    return jsonError((e as Error).message, 502);
  }
  if (first.done) return jsonError("The model had no answer. Try again, or put it another way.", 502);
  let full = "";
  let told = false;
  const finish = () => {
    if (full && !told) onDone?.(full);
    told = true;
  };
  const stream = new ReadableStream({
    async start(controller) {
      try {
        for (let r: IteratorResult<string, unknown> = first; !r.done; r = await it.next()) {
          full += r.value;
          controller.enqueue(enc.encode(r.value));
        }
        finish();
      } catch (e) {
        try {
          controller.enqueue(enc.encode(`\n\n*The answer stopped here: ${plain((e as Error).message)}*`));
        } catch {
          /* the browser went away */
        }
        finish();
      } finally {
        try {
          controller.close();
        } catch {
          /* already closed */
        }
      }
    },
    async cancel() {
      await it.return?.();
      finish(); // what was said until then
    },
  });
  return new Response(stream, { headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });
}
