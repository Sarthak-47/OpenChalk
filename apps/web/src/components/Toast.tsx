"use client";

import { useEffect, useState } from "react";

const EVENT = "openchalk-toast";
/** One short line at the bottom of the page: what just happened somewhere else on it. */
export const toast = (text: string) => window.dispatchEvent(new CustomEvent(EVENT, { detail: text }));

export function Toasts() {
  const [said, setSaid] = useState<{ text: string; n: number } | null>(null);
  useEffect(() => {
    let t: ReturnType<typeof setTimeout>;
    const show = (e: Event) => {
      clearTimeout(t);
      setSaid((s) => ({ text: (e as CustomEvent<string>).detail, n: (s?.n ?? 0) + 1 }));
      t = setTimeout(() => setSaid(null), 3600);
    };
    window.addEventListener(EVENT, show);
    return () => {
      clearTimeout(t);
      window.removeEventListener(EVENT, show);
    };
  }, []);
  return <div role="status" aria-live="polite">{said && <p key={said.n} className="toast">{said.text}</p>}</div>;
}
