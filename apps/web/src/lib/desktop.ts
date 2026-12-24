"use client";

import { useSyncExternalStore } from "react";

/** What the desktop app (apps/desktop) lets its pages ask for. Undefined in a browser. */
export interface Desktop {
  ollama: {
    status(): Promise<OllamaStatus>;
    start(): Promise<unknown>;
    openDownloadPage(): Promise<void>;
    pull(model: string): Promise<{ ok: boolean; cancelled?: boolean; error?: string }>;
    cancel(): Promise<void>;
    onProgress(f: (p: { status: string; fraction: number }) => void): () => void;
  };
  voice: {
    /** Sizes in bytes: the whole download, and what is still missing from it. */
    status(): Promise<{ state: "ready" | "missing" | "downloading"; total: number; left: number }>;
    install(): Promise<{ ok: boolean; cancelled?: boolean; error?: string }>;
    cancel(): Promise<void>;
    onProgress(f: (p: { status: string; fraction: number }) => void): () => void;
  };
  /** Null when this is the newest version, or when that could not be found out. */
  checkForUpdate(): Promise<{ version: string } | null>;
  openReleases(): Promise<void>;
  openLibrary(): Promise<void>;
}

export interface OllamaStatus {
  state: "ready" | "no-models" | "not-running" | "not-installed" | "port-conflict" | "not-responding";
  url?: string;
  suggestion: { model: string | null; download?: number; why: string };
}

export const desktop = () => (typeof window === "undefined" ? undefined : (window as { openchalkDesktop?: Desktop }).openchalkDesktop);
const never = () => () => {};
export const useDesktop = () => useSyncExternalStore(never, desktop, () => undefined);
