"use client";

/**
 * Text-to-speech with word timing, so the board can draw on cue.
 * Local engine (Kokoro, private) when running; otherwise the browser's voices.
 */

export interface Speaker {
  /** Speak; onWord fires as each word starts (index into splitWords(text)). */
  speak(text: string, onWord: (index: number) => void, signal: AbortSignal): Promise<void>;
  stop(): void;
  /** What comes next, so that its sound is ready when this sentence ends. */
  prepare?(text: string): void;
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

const NOVELTY = /\b(?:Albert|Bad News|Bahh|Bells|Boing|Bubbles|Cellos|Good News|Jester|Organ|Superstar|Trinoids|Whisper|Wobble|Zarvox|Fred|Junior|Ralph|Kathy|Eddy|Flo|Grandma|Grandpa|Reed|Rocko|Sandy|Shelley)\b/;

/** English voices, best first. Voices on this device lead: the others send the text to the browser's maker. */
export function rankVoices(voices: SpeechSynthesisVoice[]): SpeechSynthesisVoice[] {
  const score = (v: SpeechSynthesisVoice) =>
    (v.localService ? 100 : 0) + (/natural|premium|enhanced|neural|siri/i.test(v.name) ? 40 : 0) + (v.default ? 5 : 0) - (NOVELTY.test(v.name) ? 200 : 0) - (/compact|espeak/i.test(v.name) ? 20 : 0);
  return voices.filter((v) => /^en\b/.test(v.lang.toLowerCase().replace("_", "-"))).sort((a, b) => score(b) - score(a));
}

export function listVoices(): SpeechSynthesisVoice[] {
  return typeof speechSynthesis === "undefined" ? [] : rankVoices(speechSynthesis.getVoices());
}

/** Split at the ends of sentences, and long ones at a comma: Chrome cuts some voices off after 15 seconds. */
export function pieces(words: string[], most = 24): { from: number; words: string[] }[] {
  const out: { from: number; words: string[] }[] = [];
  for (let from = 0; from < words.length; ) {
    const part = words.slice(from, from + most);
    const stop = part.findIndex((w, i) => i >= 3 && /[.!?]["')\]]?$/.test(w) && !/^(?:e\.g|i\.e|etc|vs|Dr|Mr|Ms|Fig|Eq)\.$/i.test(w));
    const comma = from + most < words.length ? part.findLastIndex((w, i) => i >= 6 && /[,;:]$/.test(w)) : -1;
    const n = stop >= 0 ? stop + 1 : comma >= 0 ? comma + 1 : part.length;
    out.push({ from, words: part.slice(0, n) });
    from += n;
  }
  return out;
}

let unlocked = false;
/** iPhones speak only after a tap has said something. Call it first in the tap's handler, before any await. */
export function unlockSpeech(): void {
  if (unlocked || typeof speechSynthesis === "undefined") return;
  unlocked = true;
  const u = new SpeechSynthesisUtterance(" ");
  u.volume = 0;
  speechSynthesis.speak(u);
}

export class BrowserSpeaker implements Speaker {
  readonly kind = "browser" as const;
  /** Chrome may throw away an utterance nothing refers to, and its "end" then never comes. */
  private current: SpeechSynthesisUtterance | null = null;
  /** Learned from each piece, for voices that do not say where they are. */
  private msPerChar = 68;
  constructor(
    private voiceName: string | null = null,
    private rate = 1,
  ) {}

  async speak(text: string, onWord: (i: number) => void, signal: AbortSignal): Promise<void> {
    const words = splitWords(text);
    let last = -1;
    const fire = (i: number) => {
      while (last < Math.min(i, words.length - 1)) onWord(++last);
    };
    for (const p of pieces(words)) {
      if (typeof speechSynthesis === "undefined" || signal.aborted) return;
      const heard = await this.say(p.words, (i) => fire(p.from + i), signal);
      // No voice could play it (no audio device, or none installed): keep the captions moving at reading speed.
      if (!heard && !signal.aborted) await new SilentSpeaker().speak(p.words.join(" "), (i) => fire(p.from + i), signal);
      if (!signal.aborted) fire(p.from + p.words.length - 1);
    }
  }

  /** One piece. False when it was never spoken. */
  private say(words: string[], fire: (i: number) => void, signal: AbortSignal): Promise<boolean> {
    return new Promise((resolve) => {
      const text = words.join(" ");
      const starts = words.map((_, i) => words.slice(0, i).join(" ").length + (i ? 1 : 0));
      const wordAt = (char: number) => Math.max(0, starts.findLastIndex((s) => s <= char));
      const voices = listVoices();
      const voice = voices.find((v) => v.name === this.voiceName) ?? voices[0];
      const u = (this.current = new SpeechSynthesisUtterance(text));
      u.lang = voice?.lang ?? "en-US"; // Android chooses by this
      if (voice) u.voice = voice;
      u.rate = this.rate;

      let from = 0;
      let exact = false;
      let tick: ReturnType<typeof setInterval> | undefined;
      const finish = (heard: boolean) => {
        clearInterval(tick);
        clearTimeout(late);
        signal.removeEventListener("abort", stop);
        if (this.current === u) this.current = null;
        resolve(heard);
      };
      const stop = () => {
        speechSynthesis.cancel();
        finish(true);
      };
      // Some voices never start, or never say that they have ended. The lesson must go on.
      const giveUp = (heard: boolean) => () => {
        finish(heard); // first, so that cancel()'s own events find nothing to do
        speechSynthesis.cancel();
      };
      let late = setTimeout(giveUp(false), 5000);
      u.onstart = () => {
        from = performance.now();
        fire(0);
        clearTimeout(late);
        late = setTimeout(giveUp(true), (text.length * this.msPerChar * 2.5) / this.rate + 3000);
        tick = setInterval(() => {
          if (!exact) fire(wordAt(((performance.now() - from) * this.rate) / this.msPerChar));
        }, 60);
      };
      u.onboundary = (e) => {
        if (e.name && e.name !== "word") return;
        exact = true;
        fire(wordAt(e.charIndex));
      };
      u.onend = () => {
        const pace = ((performance.now() - from) * this.rate) / text.length;
        if (from && text.length > 20 && pace > 25 && pace < 200) this.msPerChar = (this.msPerChar + pace) / 2;
        finish(from > 0);
      };
      u.onerror = (e) => finish(from > 0 || e.error === "interrupted" || e.error === "canceled");
      signal.addEventListener("abort", stop);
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
  private next: { text: string; reply: Promise<TtsReply | null>; cancel: AbortController } | null = null;
  constructor(
    private voice = "af_heart",
    private rate = 1,
  ) {}

  private async sound(text: string, signal: AbortSignal): Promise<TtsReply | null> {
    const res = await fetch("/api/engine/tts", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text, voice: this.voice }),
      signal,
    }).catch(() => null);
    return res?.ok ? ((await res.json().catch(() => null)) as TtsReply | null) : null;
  }

  prepare(text: string): void {
    if (this.next?.text === text) return;
    this.next?.cancel.abort();
    const cancel = new AbortController();
    this.next = { text, cancel, reply: this.sound(text, cancel.signal) };
  }

  async speak(text: string, onWord: (i: number) => void, signal: AbortSignal): Promise<void> {
    const ready = this.next?.text === text ? this.next : null;
    if (ready) this.next = null;
    const reply = (await ready?.reply) ?? (signal.aborted ? null : await this.sound(text, signal));
    if (signal.aborted) return;
    if (!reply) return new BrowserSpeaker().speak(text, onWord, signal);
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
    this.next?.cancel.abort();
    this.next = null;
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
