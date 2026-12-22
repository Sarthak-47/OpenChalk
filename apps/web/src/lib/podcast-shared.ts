import type { Citation } from "./rag";

/** Podcast types and constants that the browser player also needs (no server imports here). */

export const HOSTS = { A: "Maya", B: "Dev" } as const;
export type Host = keyof typeof HOSTS;

export interface PodcastLine {
  host: Host;
  text: string;
  /** Optional formula shown on screen while the line is spoken. */
  formula?: string;
  citation: Citation | null;
}

/** A question asked partway through, about what was just said. */
export interface Recall {
  /** Asked once this line has been spoken. */
  after: number;
  question: string;
  answer: string;
  formula?: string;
  topic?: string;
  citation: Citation | null;
}

export interface Podcast {
  title: string;
  minutes: number;
  focus?: string;
  lines: PodcastLine[];
  /** Missing on episodes made before recall pauses existed. */
  recalls?: Recall[];
  generatedAt: string;
}

export const PODCAST_LENGTHS = [5, 10, 15] as const;

export type RecallResult = "got" | "missed" | "heard";

/** Where the listener is in one episode. Kept on the device. */
export interface Listening {
  /** generatedAt of the episode this belongs to: a new episode starts fresh. */
  episode: string;
  index: number;
  finished: boolean;
  /** How each recall question went, by the line it follows. */
  results: Record<number, RecallResult>;
}

export function listeningFor(p: Podcast, saved: Listening | null): Listening {
  if (saved?.episode === p.generatedAt && saved.index < p.lines.length) return saved;
  return { episode: p.generatedAt, index: 0, finished: false, results: {} };
}

/** Minutes of speech left from a line, at normal speed. */
export function minutesLeft(p: Podcast, index: number): number {
  const words = p.lines.slice(index).reduce((n, l) => n + l.text.split(/\s+/).length, 0);
  return Math.max(1, Math.round(words / WORDS_PER_MINUTE));
}

export const WORDS_PER_MINUTE = 150;
