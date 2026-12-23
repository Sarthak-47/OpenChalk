import { withCancel } from "./llm/cancel";

/** Server helpers for route handlers. */

export function jsonError(message: string, status = 400): Response {
  return Response.json({ error: message }, { status });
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
        const result = await withCancel(signal, () => work(send, signal));
        send({ type: "done", result });
      } catch (e) {
        if (!signal.aborted) send({ type: "error", error: (e as Error).message });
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
  const stream = new ReadableStream({
    async start(controller) {
      try {
        for (let r: IteratorResult<string, unknown> = first; !r.done; r = await it.next()) {
          full += r.value;
          controller.enqueue(enc.encode(r.value));
        }
        onDone?.(full);
      } catch (e) {
        try {
          controller.enqueue(enc.encode(`\n\n*The answer stopped here: ${(e as Error).message}*`));
        } catch {
          /* the browser went away */
        }
        if (full) onDone?.(full);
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
    },
  });
  return new Response(stream, { headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });
}
