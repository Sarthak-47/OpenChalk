"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { plainProblem } from "@/lib/client";

export interface Help {
  title: string;
  text: string;
  error?: string;
  busy: boolean;
}

/** The tutor's answer as it arrives. A new question ends the one before. */
export function useHelp(url = "/api/code/help") {
  const [help, setHelp] = useState<Help | null>(null);
  const going = useRef<AbortController | null>(null);
  useEffect(() => () => going.current?.abort(), []);

  const ask = useCallback(async (title: string, body: () => Promise<object> | object) => {
    going.current?.abort();
    const mine = (going.current = new AbortController());
    setHelp({ title, text: "", busy: true });
    const set = (h: Partial<Help>) => going.current === mine && setHelp((was) => was && { ...was, ...h });
    try {
      const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(await body()), signal: mine.signal });
      if (!res.ok || !res.body) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? "The tutor did not answer. Try again.");
      const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
      let text = "";
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        set({ text: (text += value) });
      }
      set({ busy: false });
    } catch (e) {
      if (!mine.signal.aborted) set({ busy: false, error: plainProblem(e) });
    }
  }, [url]);
  const close = useCallback(() => {
    going.current?.abort();
    going.current = null;
    setHelp(null);
  }, []);
  return { help, ask, close };
}
