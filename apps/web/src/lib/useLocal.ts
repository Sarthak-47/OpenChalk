"use client";

import { useSyncExternalStore } from "react";

/** A value kept in localStorage: per device, survives reloads, shared across tabs. */

const EVENT = "openchalk-local";

function subscribe(cb: () => void) {
  window.addEventListener("storage", cb);
  window.addEventListener(EVENT, cb);
  return () => {
    window.removeEventListener("storage", cb);
    window.removeEventListener(EVENT, cb);
  };
}

export function useLocal<T>(key: string, fallback: T): [T, (v: T) => void] {
  const raw = useSyncExternalStore(subscribe, () => localStorage.getItem(key), () => null);
  const value = raw === null ? fallback : (JSON.parse(raw) as T);
  const set = (v: T) => {
    localStorage.setItem(key, JSON.stringify(v));
    window.dispatchEvent(new Event(EVENT));
  };
  return [value, set];
}
