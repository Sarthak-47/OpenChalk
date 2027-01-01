"use client";

import { BASE } from "@/lib/base";

/**
 * Microphone with a simple voice-activity detector. Used to notice when the
 * student starts talking over the tutor (barge-in) and, with the local
 * engine, to record each utterance as 16 kHz WAV for speech-to-text.
 */

export function encodeWav(samples: Float32Array, inRate: number, outRate = 16000): Blob {
  const ratio = inRate / outRate;
  const n = Math.floor(samples.length / ratio);
  const pcm = new Int16Array(n);
  for (let i = 0; i < n; i++) {
    // Average the samples in each output slot (cheap low-pass).
    const a = Math.floor(i * ratio);
    const b = Math.min(samples.length, Math.floor((i + 1) * ratio));
    let s = 0;
    for (let k = a; k < b; k++) s += samples[k];
    const v = Math.max(-1, Math.min(1, s / Math.max(1, b - a)));
    pcm[i] = v < 0 ? v * 0x8000 : v * 0x7fff;
  }
  const buf = new ArrayBuffer(44 + pcm.byteLength);
  const dv = new DataView(buf);
  const str = (o: number, s: string) => [...s].forEach((c, i) => dv.setUint8(o + i, c.charCodeAt(0)));
  str(0, "RIFF");
  dv.setUint32(4, 36 + pcm.byteLength, true);
  str(8, "WAVE");
  str(12, "fmt ");
  dv.setUint32(16, 16, true);
  dv.setUint16(20, 1, true);
  dv.setUint16(22, 1, true);
  dv.setUint32(24, outRate, true);
  dv.setUint32(28, outRate * 2, true);
  dv.setUint16(32, 2, true);
  dv.setUint16(34, 16, true);
  str(36, "data");
  dv.setUint32(40, pcm.byteLength, true);
  new Int16Array(buf, 44).set(pcm);
  return new Blob([buf], { type: "audio/wav" });
}

export interface MicEvents {
  onSpeechStart?: () => void;
  onSpeechEnd?: (wav: Blob) => void;
  onLevel?: (level: number) => void;
}

export class Mic {
  private ctx: AudioContext | null = null;
  private stream: MediaStream | null = null;
  private frames: Float32Array[] = [];
  private preroll: Float32Array[] = [];
  private speaking = false;
  private above = 0;
  private below = 0;
  /** The last piece of speech, and when it ended. */
  private said: Float32Array[] = [];
  private endedAt: number | null = null;
  private floor = 0.01;
  /** Raise the bar while the tutor is talking, so its own voice is not mistaken for the student's. */
  sensitivity: "normal" | "guarded" = "normal";
  /** People stop to think in the middle of an answer. Speech that goes on within this time belongs to the same answer. */
  joinWithin = 0;

  constructor(private events: MicEvents) {}

  async start(): Promise<void> {
    this.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    this.ctx = new AudioContext();
    await this.ctx.audioWorklet.addModule(`${BASE}pcm-worklet.js`);
    const src = this.ctx.createMediaStreamSource(this.stream);
    const node = new AudioWorkletNode(this.ctx, "pcm-tap");
    const frameMs = (2048 / this.ctx.sampleRate) * 1000;
    node.port.onmessage = (e: MessageEvent<Float32Array>) => this.onFrame(e.data, frameMs);
    src.connect(node);
  }

  private onFrame(f: Float32Array, frameMs: number) {
    let sum = 0;
    for (let i = 0; i < f.length; i++) sum += f[i] * f[i];
    const rms = Math.sqrt(sum / f.length);
    this.events.onLevel?.(rms);
    if (!this.speaking) this.floor = this.floor * 0.97 + Math.min(rms, 0.05) * 0.03;
    const threshold = Math.max(this.sensitivity === "guarded" ? 0.05 : 0.018, this.floor * (this.sensitivity === "guarded" ? 5 : 3));
    if (this.speaking) this.frames.push(f);
    else {
      this.preroll.push(f);
      if (this.preroll.length > Math.ceil(300 / frameMs)) this.preroll.shift();
    }
    if (rms > threshold) {
      this.above += frameMs;
      this.below = 0;
      if (!this.speaking && this.above >= (this.sensitivity === "guarded" ? 300 : 160)) {
        this.speaking = true;
        this.frames = this.endedAt !== null && performance.now() - this.endedAt < this.joinWithin ? [...this.said, ...this.preroll] : [...this.preroll];
        this.events.onSpeechStart?.();
      }
    } else {
      this.below += frameMs;
      this.above = Math.max(0, this.above - frameMs);
      if (this.speaking && this.below >= 750) this.cut();
    }
  }

  /** The end of a piece of speech: hands it over. */
  private cut() {
    this.speaking = false;
    this.said = this.frames;
    this.endedAt = performance.now();
    const len = this.frames.reduce((n, x) => n + x.length, 0);
    const all = new Float32Array(len);
    let o = 0;
    for (const x of this.frames) {
      all.set(x, o);
      o += x.length;
    }
    this.frames = [];
    if (this.ctx && len / this.ctx.sampleRate > 0.35) this.events.onSpeechEnd?.(encodeWav(all, this.ctx.sampleRate));
  }

  /** Stops, and hands over what was being said. */
  finish(): void {
    if (this.speaking) this.cut();
    this.stop();
  }

  stop(): void {
    this.stream?.getTracks().forEach((t) => t.stop());
    void this.ctx?.close();
    this.ctx = null;
    this.stream = null;
  }
}

/* ---------- browser speech recognition (fallback) ---------- */

type Recognition = {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((e: { resultIndex: number; results: ArrayLike<{ 0: { transcript: string }; isFinal: boolean }> }) => void) | null;
  onend: (() => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
};

export function browserSttAvailable(): boolean {
  // The desktop app has the name but not the service behind it: listening would fail on the first word.
  return typeof window !== "undefined" && !("openchalkDesktop" in window) && ("SpeechRecognition" in window || "webkitSpeechRecognition" in window);
}

const PROBLEMS: Record<string, string> = {
  "not-allowed": "The microphone is blocked. Allow it in the address bar, or type.",
  "audio-capture": "No microphone was found. Type instead.",
  network: "Your browser could not reach its speech service. Type instead.",
  "service-not-allowed": "This browser does not offer speech recognition here. Type instead.",
};

/** Listen for one utterance. Resolves with the final text ("" if nothing heard). */
export function listenOnce(onInterim: (t: string) => void, onProblem: (text: string) => void = () => {}, lang = navigator.language || "en-US"): { done: Promise<string>; stop: () => void } {
  const Ctor = (window as unknown as { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition }).SpeechRecognition ??
    (window as unknown as { webkitSpeechRecognition: new () => Recognition }).webkitSpeechRecognition;
  const rec = new Ctor();
  rec.lang = lang;
  rec.interimResults = true;
  rec.continuous = false;
  let finalText = "";
  const done = new Promise<string>((resolve) => {
    rec.onresult = (e) => {
      let interim = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        if (r.isFinal) finalText += r[0].transcript;
        else interim += r[0].transcript;
      }
      onInterim(finalText + interim);
    };
    rec.onend = () => resolve(finalText.trim());
    rec.onerror = (e) => {
      if (PROBLEMS[e.error]) onProblem(PROBLEMS[e.error]);
      resolve(finalText.trim());
    };
  });
  rec.start();
  return { done, stop: () => rec.stop() };
}
