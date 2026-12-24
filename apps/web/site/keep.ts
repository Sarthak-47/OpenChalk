import { readLocal } from "@/lib/useLocal";
import { askFor } from "./bridge";
import { nav } from "./shims/navigation";

/**
 * Work on the website lives in one browser, which may clear it. So OpenChalk
 * can keep a copy in a folder the student picks. Each device writes only its
 * own file there and joins in the others, so a folder synced by Drive, OneDrive
 * or Dropbox also carries work between computers, and never has two writers.
 */
export interface Keeping {
  /** Can this browser write to a folder at all? Only Chrome and Edge on a computer can. */
  able: boolean;
  /** The chosen folder. "asleep": the browser wants the student's OK again. */
  folder?: { name: string; asleep: boolean };
  lastCopy?: string;
  /** Work that is in no copy, for a week or more. */
  overdue: boolean;
  error?: string;
}

const WEEK = 7 * 24 * 60 * 60 * 1000;
const OFTEN = 5 * 60 * 1000;
const FILE = /^OpenChalk ([\w-]{1,60})\.openchalk-backup$/;

let now: Keeping = { able: "showDirectoryPicker" in globalThis, overdue: false };
const listeners = new Set<() => void>();
const say = (change: Partial<Keeping>) => {
  now = { ...now, ...change };
  listeners.forEach((f) => f());
};
export const keeping = {
  subscribe: (f: () => void) => {
    listeners.add(f);
    return () => void listeners.delete(f);
  },
  get: () => now,
};

/* ---------- small things kept beside the library ---------- */

/** What the last copy held (`mark`), and since when there is newer work. */
type Note = { mark?: number; at?: string; since?: number; seen?: Record<string, string> };
const note = () => readLocal<Note>("openchalk-copy", {});
const jot = (n: Note) => localStorage.setItem("openchalk-copy", JSON.stringify({ ...note(), ...n }));

/** localStorage cannot hold a folder; IndexedDB can. */
function store<T>(mode: IDBTransactionMode, work: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open("openchalk-folder", 1);
    open.onupgradeneeded = () => open.result.createObjectStore("folder");
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const t = db.transaction("folder", mode);
      const r = work(t.objectStore("folder"));
      t.oncomplete = () => {
        db.close();
        resolve(r.result);
      };
      t.onabort = t.onerror = () => {
        db.close();
        reject(t.error);
      };
    };
  });
}

/* ---------- the folder ---------- */

/** createWritable writes beside the file and swaps it in on close, so a crash leaves the last good copy. */
async function write(dir: FileSystemDirectoryHandle, name: string, blob: Blob) {
  const file = await dir.getFileHandle(name, { create: true });
  const w = await file.createWritable();
  try {
    await w.write(blob);
    await w.close();
  } catch (e) {
    await w.abort().catch(() => {});
    throw e;
  }
  if ((await file.getFile()).size !== blob.size) throw new Error("The copy was not written in full.");
}

/** Join in what other devices saved here. A file already read is not read again until it changes. */
async function joinOthers(dir: FileSystemDirectoryHandle, me: string) {
  const seen = note().seen ?? {};
  let joined = false;
  for await (const [name, h] of dir.entries()) {
    if (h.kind !== "file" || !FILE.test(name) || name === `OpenChalk ${me}.openchalk-backup`) continue;
    const f = await (h as FileSystemFileHandle).getFile();
    const mark = `${f.lastModified}:${f.size}`;
    if (seen[name] === mark) continue;
    const r = await fetch("/api/backup", { method: "POST", body: f });
    // Unreadable: perhaps the sync has not finished. It is tried again next time.
    if (!r.ok) continue;
    seen[name] = mark;
    jot({ seen });
    joined = true;
  }
  if (joined) nav.go(nav.href, "refresh");
}

async function copyTo(dir: FileSystemDirectoryHandle) {
  // One tab at a time is enough.
  await navigator.locks.request("openchalk-copy", { ifAvailable: true }, async (lock) => {
    if (!lock) return;
    const { mark } = await askFor<{ mark: number }>({ kind: "mark" });
    const res = await fetch("/api/backup");
    if (!res.ok) throw new Error("The copy could not be made.");
    const me = res.headers.get("x-device") ?? "library";
    await write(dir, `OpenChalk ${me}.openchalk-backup`, await res.blob());
    copied(mark);
    await joinOthers(dir, me);
  });
}

function copied(mark: number) {
  const at = new Date().toISOString();
  jot({ mark, at, since: undefined });
  say({ lastCopy: at, overdue: false, error: undefined });
}

async function folderNow(): Promise<FileSystemDirectoryHandle | null> {
  const dir = await store<FileSystemDirectoryHandle | undefined>("readonly", (s) => s.get("dir")).catch(() => undefined);
  if (!dir) {
    if (now.folder) say({ folder: undefined });
    return null;
  }
  const asleep = (await dir.queryPermission({ mode: "readwrite" })) !== "granted";
  if (now.folder?.name !== dir.name || now.folder.asleep !== asleep) say({ folder: { name: dir.name, asleep } });
  return asleep ? null : dir;
}

let checking = false;
async function check(leaving = false) {
  if (checking) return;
  checking = true;
  try {
    const { mark, subjects } = await askFor<{ mark: number; subjects: number }>({ kind: "mark" });
    if (!subjects) return;
    void navigator.storage.persist?.();
    const dir = await folderNow();
    const n = note();
    if (n.mark === mark) return;
    if (!n.since) jot({ since: Date.now() });
    const last = n.at ? Date.parse(n.at) : 0;
    if (dir && (leaving || Date.now() - last > OFTEN)) await copyTo(dir);
    else if (!dir) say({ overdue: Date.now() - (n.since ?? Date.now()) > WEEK });
  } catch (e) {
    if (now.folder) say({ error: `The copy in “${now.folder.name}” could not be saved. ${(e as Error).message}` });
  } finally {
    checking = false;
  }
}

/* ---------- what the buttons do ---------- */

export async function keepIn(dir: FileSystemDirectoryHandle) {
  await store("readwrite", (s) => s.put(dir, "dir"));
  say({ folder: { name: dir.name, asleep: false }, error: undefined });
  await copyTo(dir).catch((e: Error) => say({ error: `The copy could not be saved. ${e.message}` }));
}

export async function chooseFolder() {
  const dir = await showDirectoryPicker({ id: "openchalk", mode: "readwrite", startIn: "documents" }).catch((e: Error) => {
    if (e.name === "AbortError") return null; // the student closed the window
    throw e;
  });
  if (dir) await keepIn(dir);
}

export async function wakeFolder() {
  const dir = await store<FileSystemDirectoryHandle | undefined>("readonly", (s) => s.get("dir"));
  if (dir && (await dir.requestPermission({ mode: "readwrite" })) === "granted") await keepIn(dir);
}

export async function forgetFolder() {
  await store("readwrite", (s) => s.delete("dir"));
  say({ folder: undefined, error: undefined });
}

export function startKeeping() {
  say({ lastCopy: note().at });
  // Settings saved a copy by hand.
  addEventListener("openchalk-copied", () => void askFor<{ mark: number }>({ kind: "mark" }).then(({ mark }) => copied(mark)));
  document.addEventListener("visibilitychange", () => document.visibilityState === "hidden" && void check(true));
  setInterval(() => void check(), 60_000);
  void check();
}
