/** One task, one timer, nothing else on screen. Kept on the device, so it survives moving between pages. */

export interface Focus {
  title: string;
  href: string;
  /** The planned task to tick off at the end, if it is one. */
  task?: { setId: string; date: string; kind: string };
  mode: "work" | "break";
  /** When it ends, or null while paused. */
  endsAt: number | null;
  /** Milliseconds left at the moment it was paused. */
  left: number;
}

export const FOCUS_KEY = "openchalk:focus";
const MIN = 60_000;

/** Short enough to begin, long enough to get somewhere. */
export const chunkOf = (minutes: number) => Math.min(25, Math.max(5, minutes));

export function startFocus(what: Pick<Focus, "title" | "href" | "task">, minutes: number, now: number): Focus {
  return { ...what, mode: "work", endsAt: now + minutes * MIN, left: minutes * MIN };
}

export const leftOf = (f: Focus, now: number) => Math.max(0, f.endsAt === null ? f.left : f.endsAt - now);

export function togglePause(f: Focus, now: number): Focus {
  return f.endsAt === null ? { ...f, endsAt: now + f.left } : { ...f, endsAt: null, left: leftOf(f, now) };
}

export const again = (f: Focus, mode: Focus["mode"], minutes: number, now: number): Focus => ({ ...f, mode, endsAt: now + minutes * MIN, left: minutes * MIN });

export function clock(ms: number): string {
  const s = Math.ceil(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}
