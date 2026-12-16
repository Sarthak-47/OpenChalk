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
        const result = await work(send, signal);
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

export function textStream(gen: AsyncIterable<string>, onDone?: (full: string) => void): Response {
  const enc = new TextEncoder();
  let full = "";
  const stream = new ReadableStream({
    async start(controller) {
      try {
        for await (const d of gen) {
          full += d;
          controller.enqueue(enc.encode(d));
        }
        onDone?.(full);
      } catch (e) {
        controller.enqueue(enc.encode(`\n\n⚠️ ${(e as Error).message}`));
      } finally {
        controller.close();
      }
    },
  });
  return new Response(stream, { headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });
}
