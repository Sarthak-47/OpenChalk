"use client";

/** Browser helpers for calling the API. */

/** What went wrong, for a student. Browsers only say "Failed to fetch" or "network error". */
export function plainProblem(e: unknown): string {
  const { name, message } = e as Error;
  if (name === "TypeError" && /fetch|network|terminated|load failed|connection/i.test(message)) return "OpenChalk lost the connection before this was finished. What was saved is safe. Check that it is still open and that you are online, then try again.";
  return message;
}

export async function postJson<T>(url: string, body: unknown, method = "POST", signal?: AbortSignal): Promise<T> {
  const res = await fetch(url, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal }).catch((e) => {
    throw signal?.aborted ? e : new Error(plainProblem(e));
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as { error?: string }).error ?? `Request failed (${res.status})`);
  return data as T;
}

/** Read an NDJSON response, calling onLine for each object; resolves with the "done" result. */
export async function readNdjson<T>(res: Response, onLine: (obj: Record<string, unknown>) => void = () => {}): Promise<T> {
  if (!res.ok || !res.body) {
    const data = await res.json().catch(() => ({}));
    throw new Error((data as { error?: string }).error ?? `Request failed (${res.status})`);
  }
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buf = "";
  let result: T | undefined;
  let ended = false;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) {
      if (result === undefined && !ended) throw new TypeError("network error"); // it stopped without a last line
      break;
    }
    buf += value;
    const lines = buf.split("\n");
    buf = lines.pop() ?? "";
    for (const line of lines) {
      if (!line.trim()) continue;
      const obj = JSON.parse(line) as Record<string, unknown>;
      if (obj.type === "error") throw new Error(String(obj.error));
      if (obj.type === "done") {
        result = obj.result as T;
        ended = true;
      } else onLine(obj);
    }
  }
  return result as T;
}

export function download(filename: string, content: string | Blob, mime = "text/plain") {
  const url = URL.createObjectURL(new Blob([content], { type: mime }));
  const a = Object.assign(document.createElement("a"), { href: url, download: filename });
  a.click();
  URL.revokeObjectURL(url);
}
