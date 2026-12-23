import type { Answer, Ask, FromWorker, ToWorker } from "./protocol";

/** The page's side: fetch("/api/…") goes to the worker instead of a server, so no component has to know. */
const worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
const open = new Map<string, (a: Answer) => void>();
const post = (m: ToWorker) => worker.postMessage(m);
export const trouble = new EventTarget();
worker.onmessage = ({ data }: MessageEvent<FromWorker>) => {
  if (data.id) open.get(data.id)?.(data.answer);
  else if (data.answer.type === "outdated") trouble.dispatchEvent(new Event("outdated"));
  else if (data.answer.type === "error") trouble.dispatchEvent(new CustomEvent("trouble", { detail: data.answer.error }));
};

export function askFor<T>(ask: Ask): Promise<T> {
  const id = crypto.randomUUID();
  return new Promise((resolve, reject) => {
    let value: unknown;
    open.set(id, (a) => {
      if (a.type === "value") value = a.value;
      if (a.type === "error") reject(new Error(a.error));
      if (a.type === "end") resolve(value as T);
      if (a.type === "end" || a.type === "error") open.delete(id);
    });
    post({ id, ask });
  });
}

const real = globalThis.fetch.bind(globalThis);

export const isApi = (href: string) => {
  const u = new URL(href, location.href);
  return u.origin === location.origin && u.pathname.startsWith("/api/");
};

async function viaWorker(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const req = new Request(input, init);
  const { signal } = req;
  signal.throwIfAborted();
  const blob = req.method === "GET" || req.method === "HEAD" ? null : await req.blob();
  const id = crypto.randomUUID();
  return new Promise((resolve, reject) => {
    let body: ReadableStreamDefaultController<Uint8Array> | undefined;
    const stop = () => {
      open.delete(id);
      post({ id, abort: true });
    };
    const onAbort = () => {
      stop();
      reject(signal.reason);
      body?.error(signal.reason);
    };
    signal.addEventListener("abort", onAbort, { once: true });
    const finish = () => {
      open.delete(id);
      signal.removeEventListener("abort", onAbort);
    };
    open.set(id, (a) => {
      if (a.type === "head") {
        const empty = a.status === 204 || a.status === 304;
        const stream = new ReadableStream<Uint8Array>({ start: (c) => void (body = c), cancel: stop });
        resolve(new Response(empty ? null : stream, { status: a.status, headers: a.headers }));
      } else if (a.type === "chunk") body?.enqueue(a.bytes);
      else if (a.type === "end") {
        finish();
        body?.close();
      } else if (a.type === "error") {
        finish();
        const e = new TypeError(a.error);
        reject(e);
        body?.error(e);
      }
    });
    post({ id, ask: { kind: "fetch", url: req.url, method: req.method, headers: [...req.headers], body: blob } });
  });
}

export function install() {
  globalThis.fetch = (input, init) => (isApi(input instanceof Request ? input.url : String(input)) ? viaWorker(input, init) : real(input, init));
  // Export links stay plain links in the app; here a click saves what the handler returns.
  document.addEventListener("click", (e) => {
    const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
    if (!a || !isApi(a.href)) return;
    e.preventDefault();
    void save(a.href);
  });
}

async function save(href: string) {
  const res = await fetch(href);
  if (!res.ok) return void alert(((await res.json().catch(() => ({}))) as { error?: string }).error ?? "This could not be saved.");
  const name = /filename="([^"]+)"/.exec(res.headers.get("content-disposition") ?? "")?.[1] ?? "openchalk";
  const url = URL.createObjectURL(await res.blob());
  Object.assign(document.createElement("a"), { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
