/** Page <-> its worker, and worker <-> the worker that holds the library. All of it can be copied by postMessage. */
export type Ask =
  | { kind: "fetch"; url: string; method: string; headers: [string, string][]; body: Blob | null }
  | { kind: "page"; url: string }
  | { kind: "backup" }
  | { kind: "status" }
  /** How many subjects and programs there are, and a number that changes with every write. */
  | { kind: "mark" }
  /** Test builds only: lets the browser tests look inside. */
  | { kind: "sql"; sql: string; args: unknown[] }
  | { kind: "build"; build: number };
export type ToWorker = { id: string; ask: Ask } | { id: string; abort: true };
export type Answer =
  | { type: "head"; status: number; headers: [string, string][] }
  | { type: "chunk"; bytes: Uint8Array }
  | { type: "value"; value: unknown }
  | { type: "end" }
  | { type: "error"; error: string }
  /** A newer version of the website has the library now: this tab has to be reloaded. */
  | { type: "outdated" };
export type FromWorker = { id: string; answer: Answer };

/** On the channel between tabs. */
export type Between =
  /** A tab opened, running this version. */
  | { t: "hello"; from: string; build: number }
  | { t: "outdated"; to: string }
  | { t: "leader"; build: number }
  | { t: "ask"; from: string; id: string; ask: Ask }
  | { t: "got"; to: string; id: string }
  | { t: "answer"; to: string; id: string; answer: Answer }
  | { t: "abort"; id: string };
