"use client";

import { useSyncExternalStore } from "react";
import { postJson } from "./client";
import type { ChatType } from "./chats";

/** The menu's list, shared by everything on the page that changes it. */

export interface Subject {
  id: string;
  title: string;
  /** Days to the exam. */
  days: number | null;
  board: string;
}
export interface Chat {
  setId: string;
  thread: string;
  title: string;
  type: ChatType;
  pinned: boolean;
}
export interface Library {
  subjects: Subject[];
  chats: Chat[];
  place: string;
}

let now: Library | null = null;
let failed = false;
let turn = 0;
const listeners = new Set<() => void>();
const tell = () => listeners.forEach((f) => f());
const subscribe = (f: () => void) => {
  listeners.add(f);
  return () => void listeners.delete(f);
};

export async function refreshChats(): Promise<void> {
  const mine = ++turn;
  try {
    const res = await fetch("/api/chats");
    if (!res.ok) throw new Error();
    const next = (await res.json()) as Library;
    if (mine !== turn) return;
    // The same again: nothing on the page has to change.
    if (failed || JSON.stringify(next) !== JSON.stringify(now)) {
      now = next;
      failed = false;
      tell();
    }
  } catch {
    if (mine !== turn) return;
    failed = true;
    tell();
  }
}

/** Show a change at once; what the library says comes after. */
export function showChange(change: (l: Library) => Library): void {
  if (!now) return;
  now = change(now);
  tell();
}

export const useLibrary = () => useSyncExternalStore(subscribe, () => now, () => null);
export const useLibraryFailed = () => useSyncExternalStore(subscribe, () => failed, () => false);

export const chatHref = (c: { setId: string; thread: string }) => `/sets/${c.setId}/chat/${encodeURIComponent(c.thread)}`;
export const chatApi = (c: { setId: string; thread: string }) => `/api/sets/${c.setId}/chats/${encodeURIComponent(c.thread)}`;

/** Start a chat and say where it is. Without a subject, one is chosen from the question. */
export async function startChat(c: { setId?: string; type?: ChatType; title?: string; ask?: string; source?: string; page?: number }): Promise<Chat & { subject: string }> {
  const made = await postJson<Chat & { subject: string }>("/api/chats", c);
  void refreshChats();
  return made;
}
