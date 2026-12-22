"use client";

import { useSyncExternalStore } from "react";

/** A value kept in localStorage: per device, survives reloads, shared across tabs. */

const EVENT = "openchalk-local";

export function subscribe(cb: () => void) {
  window.addEventListener("storage", cb);
  window.addEventListener(EVENT, cb);
  return () => {
    window.removeEventListener("storage", cb);
    window.removeEventListener(EVENT, cb);
  };
}

export function writeLocal(key: string, value: unknown) {
  localStorage.setItem(key, JSON.stringify(value));
  window.dispatchEvent(new Event(EVENT));
}

/** The value right now, for code that runs outside rendering. */
export function readLocal<T>(key: string, fallback: T): T {
  const raw = localStorage.getItem(key);
  return raw === null ? fallback : (JSON.parse(raw) as T);
}

export function useLocal<T>(key: string, fallback: T): [T, (v: T) => void] {
  const raw = useSyncExternalStore(subscribe, () => localStorage.getItem(key), () => null);
  const value = raw === null ? fallback : (JSON.parse(raw) as T);
  return [value, (v) => writeLocal(key, v)];
}
