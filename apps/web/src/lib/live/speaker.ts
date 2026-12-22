"use client";

/**
 * Text-to-speech with word timing, so the board can draw on cue.
 * Local engine (Kokoro, private) when running; otherwise the browser's voices.
 */

export interface Speaker {
  /** Speak; onWord fires as each word starts (index into splitWords(text)). */
  speak(text: string, onWord: (index: number) => void, signal: AbortSignal): Promise<void>;
  stop(): void;
  readonly kind: "engine" | "browser" | "silent";
}

export function splitWords(text: string): string[] {
  return text.split(/\s+/).filter(Boolean);
}

export function normWord(w: string): string {
  return w.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
}

/** Index of the anchor word in the sentence (first match), or 0. */
export function anchorIndex(text: string, word: string): number {
  const words = splitWords(text).map(normWord);
  const target = normWord(word);
  if (!target) return 0;
  const exact = words.indexOf(target);
  if (exact >= 0) return exact;
  const partial = words.findIndex((w) => w.startsWith(target) || target.startsWith(w));
  return partial >= 0 ? partial : 0;
}

/* ---------- browser speechSynthesis ---------- */

export function listVoices(): SpeechSynthesisVoice[] {
  if (typeof speechSynthesis === "undefined") return [];
  return speechSynthesis.getVoices().filter((v) => v.lang.toLowerCase().startsWith("en"));
}

export class BrowserSpeaker implements Speaker {
  readonly kind = "browser" as const;
  constructor(
    private voiceName: string | null = null,
    private rate = 1,
  ) {}

  speak(text: string, onWord: (i: number) => void, signal: AbortSignal): Promise<void> {
    return new Promise((resolve) => {
      if (typeof speechSynthesis === "undefined" || signal.aborted) return resolve();
      const words = splitWords(text);
      // Character offset where each word starts.
      const starts: number[] = [];
      let pos = 0;
      for (const w of words) {
        const at = text.indexOf(w, pos);
        starts.push(at);
        pos = at + w.length;
      }
      const u = new SpeechSynthesisUtterance(text);
      const voice = listVoices().find((v) => v.name === this.voiceName);
      if (voice) u.voice = voice;
      u.rate = this.rate;
      let gotBoundary = false;
      let last = -1;
      const fire = (i: number) => {
        for (let k = last + 1; k <= Math.min(i, words.length - 1); k++) onWord(k);
        last = Math.max(last, i);
      };
      // Some voices give no word boundaries: estimate from speaking rate.
      const perWord = 360 / this.rate;
      let est: ReturnType<typeof setInterval> | null = null;
      let started = false;
      u.onstart = () => {
        started = true;
        fire(0);
        let i = 0;
        est = setInterval(() => {
          if (gotBoundary) return;
          i++;
          if (i < words.length) fire(i);
        }, perWord);
      };
      u.onboundary = (e) => {
        if (e.name !== "word") return;
        gotBoundary = true;
        let i = 0;
        while (i + 1 < starts.length && starts[i + 1] <= e.charIndex) i++;
        fire(i);
      };
      const finish = () => {
        if (est) clearInterval(est);
        fire(words.length - 1);
        resolve();
      };
      // Some setups (no audio device) report "end" at once without ever
      // starting: treat that as silent and pace the captions instead.
      u.onend = () => {
        if (started || signal.aborted) return finish();
        new SilentSpeaker().speak(text, (i) => fire(i), signal).then(finish);
      };
      // No voice could play it (no audio device, or voices still loading):
      // keep the captions moving at reading speed instead of skipping ahead.
      u.onerror = (e) => {
        if (est) clearInterval(est);
        if (e.error === "interrupted" || e.error === "canceled" || signal.aborted) return finish();
        new SilentSpeaker().speak(text, (i) => fire(i), signal).then(finish);
      };
      signal.addEventListener("abort", () => {
        speechSynthesis.cancel();
        finish();
      });
      speechSynthesis.speak(u);
    });
  }

  stop() {
    if (typeof speechSynthesis !== "undefined") speechSynthesis.cancel();
  }
}

/* ---------- local engine (Kokoro) ---------- */

interface TtsReply {
  audio: string; // base64 WAV
  words: { word: string; start: number; end: number }[];
}

export class EngineSpeaker implements Speaker {
  readonly kind = "engine" as const;
  private audio: HTMLAudioElement | null = null;
  constructor(
    private voice = "af_heart",
    private rate = 1,
  ) {}

  async speak(text: string, onWord: (i: number) => void, signal: AbortSignal): Promise<void> {
    const res = await fetch("/api/engine/tts", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text, voice: this.voice }),
      signal,
    }).catch(() => null);
    if (!res?.ok) return new BrowserSpeaker().speak(text, onWord, signal);
    const reply = (await res.json()) as TtsReply;
    if (signal.aborted) return;
    const words = splitWords(text);
    // Engine words may differ in tokenisation; map by proportion.
    const times = words.map((_, i) => reply.words[Math.floor((i * reply.words.length) / words.length)]?.start ?? 0);
    return new Promise((resolve) => {
      const audio = new Audio(`data:audio/wav;base64,${reply.audio}`);
      audio.playbackRate = this.rate;
      this.audio = audio;
      let next = 0;
      let raf = 0;
      const tick = () => {
        while (next < times.length && audio.currentTime >= times[next]) onWord(next++);
        if (!audio.paused && !audio.ended) raf = requestAnimationFrame(tick);
      };
      const done = () => {
        cancelAnimationFrame(raf);
        while (next < times.length) onWord(next++);
        resolve();
      };
      audio.onplay = () => (raf = requestAnimationFrame(tick));
      audio.onended = done;
      audio.onerror = done;
      signal.addEventListener("abort", () => {
        audio.pause();
        done();
      });
      audio.play().catch(done);
    });
  }

  stop() {
    this.audio?.pause();
  }
}

/** Silent speaker for muted mode: paces words by reading speed. */
export class SilentSpeaker implements Speaker {
  readonly kind = "silent" as const;
  speak(text: string, onWord: (i: number) => void, signal: AbortSignal): Promise<void> {
    const words = splitWords(text);
    return new Promise((resolve) => {
      let i = 0;
      onWord(0);
      const t = setInterval(() => {
        i++;
        if (i >= words.length || signal.aborted) {
          clearInterval(t);
          resolve();
        } else onWord(i);
      }, 300);
    });
  }
  stop() {}
}
