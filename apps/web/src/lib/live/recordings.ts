"use client";

/**
 * Lecture recorder that does not lose audio. Every few seconds the newest
 * piece is written to IndexedDB, so after a crash, a closed tab or a flat
 * battery everything up to the last piece can still be added. A recording is
 * deleted only once it has been added as a source, or when the student says so.
 */

const DB_NAME = "openchalk-recordings";
const PIECE_MS = 4000;

export interface RecordingMeta {
  id: string;
  setId: string;
  title: string;
  mime: string;
  startedAt: number;
  /** Recorded time saved so far, pauses excluded. */
  seconds: number;
  /** Its words are in the study set. The audio stays until the student deletes it. */
  added?: boolean;
}

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore("meta", { keyPath: "id" });
      req.result.createObjectStore("pieces", { keyPath: ["id", "seq"] });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("Could not open the recordings store."));
  });
}

async function tx<T>(stores: string[], mode: IDBTransactionMode, run: (t: IDBTransaction) => IDBRequest<T> | void): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const t = db.transaction(stores, mode);
      const req = run(t);
      t.oncomplete = () => resolve(req?.result as T);
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error ?? new Error("The browser could not save the recording."));
    });
  } finally {
    db.close();
  }
}

const piecesOf = (id: string) => IDBKeyRange.bound([id, 0], [id, Infinity]);
const lockName = (id: string) => `openchalk-recording:${id}`;

/** Recordings of this set, leaving out any still being made (in any tab). */
export async function savedRecordings(setId: string): Promise<RecordingMeta[]> {
  if (typeof indexedDB === "undefined") return [];
  const all = await tx<RecordingMeta[]>(["meta"], "readonly", (t) => t.objectStore("meta").getAll());
  const held = new Set((await navigator.locks?.query())?.held?.map((l) => l.name) ?? []);
  return all.filter((m) => m.setId === setId && m.seconds > 0 && !held.has(lockName(m.id))).sort((a, b) => a.startedAt - b.startedAt);
}

export async function recordingFile(m: RecordingMeta): Promise<File> {
  const pieces = await tx<{ blob: Blob }[]>(["pieces"], "readonly", (t) => t.objectStore("pieces").getAll(piecesOf(m.id)));
  const ext = m.mime.includes("mp4") ? "m4a" : m.mime.includes("ogg") ? "ogg" : "webm";
  const name = m.title.replace(/[\\/:*?"<>|]+/g, " ").trim() || "Lecture";
  return new File(pieces.map((p) => p.blob), `${name}.${ext}`, { type: m.mime });
}

export async function markAdded(m: RecordingMeta): Promise<void> {
  await tx(["meta"], "readwrite", (t) => void t.objectStore("meta").put({ ...m, added: true }));
}

export async function deleteRecording(id: string): Promise<void> {
  await tx(["meta", "pieces"], "readwrite", (t) => {
    t.objectStore("meta").delete(id);
    t.objectStore("pieces").delete(piecesOf(id));
  });
}

export class LectureRecorder {
  private rec: MediaRecorder | null = null;
  private stream: MediaStream | null = null;
  private seq = 0;
  private writes: Promise<unknown> = Promise.resolve();
  private runningSince = 0;
  private elapsedMs = 0;
  private releaseLock: () => void = () => {};
  readonly meta: RecordingMeta;

  constructor(setId: string, title: string, private onProblem: (msg: string) => void) {
    this.meta = { id: crypto.randomUUID(), setId, title, mime: "", startedAt: Date.now(), seconds: 0 };
  }

  get seconds(): number {
    return Math.floor((this.elapsedMs + (this.runningSince ? Date.now() - this.runningSince : 0)) / 1000);
  }

  async start(): Promise<void> {
    this.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: true, autoGainControl: true } });
    const mime = ["audio/webm;codecs=opus", "audio/mp4", "audio/ogg;codecs=opus"].find((m) => MediaRecorder.isTypeSupported(m));
    this.rec = new MediaRecorder(this.stream, { mimeType: mime, audioBitsPerSecond: 48_000 });
    this.meta.mime = this.rec.mimeType || mime || "audio/webm";
    // Held while recording and dropped by the browser on a crash, so other tabs can tell the two apart.
    void navigator.locks?.request(lockName(this.meta.id), () => new Promise<void>((r) => { this.releaseLock = r; }));
    this.rec.ondataavailable = (e) => {
      if (e.data.size === 0) return;
      const piece = { id: this.meta.id, seq: this.seq++, blob: e.data };
      const meta = { ...this.meta, seconds: Math.max(1, this.seconds) };
      this.meta.seconds = meta.seconds;
      this.writes = this.writes
        .then(() => tx(["meta", "pieces"], "readwrite", (t) => { t.objectStore("pieces").put(piece); t.objectStore("meta").put(meta); }))
        .catch((err: Error) => this.onProblem(`The last few seconds could not be saved (${err.message}). Check your free disk space.`));
    };
    this.stream.getAudioTracks()[0].onended = () => this.onProblem("The microphone was disconnected. Stop to keep what was recorded.");
    this.rec.start(PIECE_MS);
    this.runningSince = Date.now();
  }

  pause(): void {
    if (this.rec?.state !== "recording") return;
    this.rec.requestData();
    this.rec.pause();
    this.elapsedMs += Date.now() - this.runningSince;
    this.runningSince = 0;
  }

  resume(): void {
    if (this.rec?.state !== "paused") return;
    this.rec.resume();
    this.runningSince = Date.now();
  }

  /** Stop and wait until every piece is on disk. */
  async stop(): Promise<RecordingMeta> {
    const rec = this.rec;
    if (rec && rec.state !== "inactive") {
      const stopped = new Promise<void>((r) => rec.addEventListener("stop", () => r(), { once: true }));
      rec.stop();
      await stopped;
    }
    if (this.runningSince) this.elapsedMs += Date.now() - this.runningSince;
    this.runningSince = 0;
    await this.writes;
    this.stream?.getTracks().forEach((t) => t.stop());
    this.releaseLock();
    return this.meta;
  }
}
