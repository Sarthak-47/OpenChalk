import { getDb } from "@/lib/db";
import { provide } from "@/lib/db/connect.web";
import type { Answer, Ask, Between, FromWorker, ToWorker } from "./protocol";
import { handle, render } from "./routes";
import { openLibrary } from "./sqlite";

/**
 * Every tab has this worker, but only one can hold the library file. A Web
 * Lock decides which: the browser gives it to the next tab when the holder
 * closes or crashes. The other workers pass their requests on.
 */
const me = crypto.randomUUID();
const tabs = new BroadcastChannel("openchalk");
const between = (m: Between) => tabs.postMessage(m);
const toPage = (m: FromWorker) => postMessage(m);

let library: Awaited<ReturnType<typeof openLibrary>> | null = null;
let build = __BUILD__;
let outdated = false;
const queue = new AbortController();
let letGo = () => {};
const timings: Record<string, number> = {};

/* ---------- doing the work (only in the tab that holds the library) ---------- */

const running = new Map<string, AbortController>();

async function work(id: string, ask: Ask, reply: (a: Answer) => void): Promise<void> {
  const stop = new AbortController();
  running.set(id, stop);
  try {
    if (ask.kind === "status") reply({ type: "value", value: { leader: me, sqlite: library!.version, timings } });
    else if (ask.kind === "mark") {
      // Bytes 25 to 28 of a SQLite file count its writes.
      const [{ n }] = library!.db.prepare("SELECT hex(substr(data, 25, 4)) n FROM sqlite_dbpage WHERE pgno = 1").all() as { n: string }[];
      const [{ s }] = library!.db.prepare("SELECT (SELECT count(*) FROM study_sets) + (SELECT count(*) FROM code_work) + (SELECT count(*) FROM drill_tries) s").all() as { s: number }[];
      reply({ type: "value", value: { mark: parseInt(n, 16), things: s } });
    } else if (ask.kind === "page") reply({ type: "value", value: await render(ask.url) });
    else if (import.meta.env.MODE === "test" && ask.kind === "sql") reply({ type: "value", value: library!.db.prepare(ask.sql).all(...(ask.args as [])) });
    else if (ask.kind === "backup") reply({ type: "value", value: library!.exportFile() });
    else if (ask.kind === "fetch") {
      const res = await handle(new Request(ask.url, { method: ask.method, headers: ask.headers, body: ask.body, signal: stop.signal }));
      reply({ type: "head", status: res.status, headers: [...res.headers] });
      if (res.body) {
        const reader = res.body.getReader();
        stop.signal.addEventListener("abort", () => void reader.cancel().catch(() => {}));
        for (let r = await reader.read(); !r.done; r = await reader.read()) reply({ type: "chunk", bytes: r.value });
      }
    }
    reply({ type: "end" });
  } catch (e) {
    reply({ type: "error", error: (e as Error).message });
  } finally {
    running.delete(id);
  }
}

/** Stop a tab's work when that tab goes away: its lock becomes free. */
const watched = new Map<string, Set<string>>();
function watch(tab: string, id: string) {
  const known = watched.get(tab);
  if (known) return void known.add(id);
  watched.set(tab, new Set([id]));
  void navigator.locks.request(`openchalk-tab-${tab}`, () => {
    for (const x of watched.get(tab) ?? []) running.get(x)?.abort();
    watched.delete(tab);
  });
}

/* ---------- versions: a tab left open for days must not hold up a newer one ---------- */

function retire() {
  if (outdated) return;
  outdated = true;
  queue.abort();
  toPage({ id: "", answer: { type: "outdated" } });
  for (const id of [...waiting.keys()]) settle(id, { type: "error", error: OLD });
}
const OLD = "OpenChalk was updated in another tab. Reload this page to carry on.";

/** Finish what is running, close the file, and let the newer tab have it. */
async function handOver() {
  const lib = library!;
  library = null;
  for (let i = 0; i < 100 && running.size; i++) await new Promise((r) => setTimeout(r, 100));
  for (const stop of running.values()) stop.abort();
  provide(null);
  lib.close();
  retire();
  letGo();
}

/* ---------- asking (every tab) ---------- */

const waiting = new Map<string, { ask: Ask; taken: boolean }>();
const safeTwice = (ask: Ask) => ask.kind !== "fetch" || ask.method === "GET";

function settle(id: string, answer: Answer) {
  if (!waiting.has(id)) return;
  if (answer.type === "end" || answer.type === "error") waiting.delete(id);
  toPage({ id, answer });
}

function send(id: string) {
  const w = waiting.get(id)!;
  if (library) {
    w.taken = true;
    void work(id, w.ask, (a) => settle(id, a));
  } else between({ t: "ask", from: me, id, ask: w.ask });
}

/** The library has a new holder. What the old one never started goes to the new one. */
function sendAgain() {
  for (const [id, w] of waiting) {
    if (w.taken && !safeTwice(w.ask)) settle(id, { type: "error", error: "The other OpenChalk tab was closed while it was working on this. Try again." });
    else {
      w.taken = false;
      send(id);
    }
  }
}

onmessage = ({ data }: MessageEvent<ToWorker>) => {
  if (import.meta.env.MODE === "test" && "ask" in data && data.ask.kind === "build") {
    build = data.ask.build;
    between({ t: "hello", from: me, build });
    return toPage({ id: data.id, answer: { type: "end" } });
  }
  if (outdated) return void ("ask" in data && toPage({ id: data.id, answer: { type: "error", error: OLD } }));
  if ("abort" in data) {
    waiting.delete(data.id);
    if (library) running.get(data.id)?.abort();
    else between({ t: "abort", id: data.id });
    return;
  }
  waiting.set(data.id, { ask: data.ask, taken: false });
  send(data.id);
};

tabs.onmessage = ({ data: m }: MessageEvent<Between>) => {
  if (outdated) return;
  if (m.t === "hello") {
    if (m.build > build) return library ? void handOver() : retire();
    if (m.build < build && library) between({ t: "outdated", to: m.from });
    return;
  }
  if (m.t === "outdated") return m.to === me ? retire() : undefined;
  if (m.t === "leader") {
    if (m.build > build) return retire();
    if (m.build < build) between({ t: "hello", from: me, build });
    return sendAgain();
  }
  if (m.t === "ask" && library) {
    between({ t: "got", to: m.from, id: m.id });
    watch(m.from, m.id);
    void work(m.id, m.ask, (answer) => between({ t: "answer", to: m.from, id: m.id, answer }));
  } else if (m.t === "abort") running.get(m.id)?.abort();
  else if (m.t === "got" && m.to === me) {
    const w = waiting.get(m.id);
    if (w) w.taken = true;
  } else if (m.t === "answer" && m.to === me) settle(m.id, m.answer);
};

void navigator.locks.request(`openchalk-tab-${me}`, () => new Promise(() => {}));
between({ t: "hello", from: me, build });
navigator.locks.request("openchalk-library", { signal: queue.signal }, async () => {
  try {
    const t0 = performance.now();
    const lib = await openLibrary();
    timings.open = performance.now() - t0;
    provide(lib.db);
    getDb(); // runs the schema and the migrations
    timings.schema = performance.now() - t0 - timings.open;
    library = lib;
  } catch (e) {
    toPage({ id: "", answer: { type: "error", error: `The library could not be opened: ${(e as Error).message}` } });
    return;
  }
  between({ t: "leader", build });
  sendAgain();
  await new Promise<void>((r) => (letGo = r)); // held until this tab closes, or a newer version asks
}).catch(() => {}); // stopped waiting: this tab is outdated
