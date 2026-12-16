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

export interface Podcast {
  title: string;
  minutes: number;
  focus?: string;
  lines: PodcastLine[];
  generatedAt: string;
}

export const PODCAST_LENGTHS = [5, 10, 15] as const;
