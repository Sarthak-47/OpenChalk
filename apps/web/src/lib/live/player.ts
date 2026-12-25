import type { BoardEvent } from "../whiteboard/events";
import { anchorIndex, type Speaker } from "./speaker";

/**
 * Plays the tutor's event stream: speaks each "say", and fires each drawing
 * when the voice reaches its anchor word. Drawings without an anchor happen
 * in order between sentences. Stop() supports barge-in.
 */

type Visual = Exclude<BoardEvent, { t: "say" } | { t: "await_student" } | { t: "clear" } | { t: "plan" }>;

export interface BoardSink {
  draw(e: Extract<BoardEvent, { t: "draw" }>): void;
  annotate(e: Extract<BoardEvent, { t: "annotate" }>): void;
  clear(): void;
  busyFor(): number;
}

export interface PlayerHooks {
  onCaption(text: string, wordIndex: number): void;
  onAwait(prompt: string): void;
  onIdle(): void;
}

interface SayEntry {
  id: string;
  text: string;
  started: boolean;
  done: boolean;
  word: number;
  pending: { index: number; e: Visual }[];
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export class LivePlayer {
  private says = new Map<string, SayEntry>();
  private orphans = new Map<string, Visual[]>();
  private queue: (() => Promise<void>)[] = [];
  private running = false;
  private abort = new AbortController();
  private spoken: string[] = [];
  private current: SayEntry | null = null;
  private ended = false;

  constructor(
    private board: BoardSink,
    private speaker: Speaker,
    private hooks: PlayerHooks,
  ) {}

  private show(e: Visual) {
    if (e.t === "draw") this.board.draw(e);
    else this.board.annotate(e);
  }

  /** Visual tied to a word in a say: fire now if the voice already passed it. */
  private attach(entry: SayEntry, e: Visual) {
    const index = e.at ? anchorIndex(entry.text, e.at.word) : 0;
    if (entry.done || (entry.started && entry.word >= index)) this.show(e);
    else entry.pending.push({ index, e });
  }

  push(e: BoardEvent): void {
    if (this.abort.signal.aborted) return;
    switch (e.t) {
      case "say": {
        const entry: SayEntry = { id: e.id, text: e.text, started: false, done: false, word: -1, pending: [] };
        this.says.set(e.id, entry);
        for (const o of this.orphans.get(e.id) ?? []) this.attach(entry, o);
        this.orphans.delete(e.id);
        this.enqueue(() => this.speakEntry(entry));
        this.prepareNext();
        break;
      }
      case "draw":
      case "annotate": {
        const sayId = e.at?.say;
        const entry = sayId ? this.says.get(sayId) : undefined;
        if (entry) this.attach(entry, e);
        else if (sayId && !this.says.has(sayId)) {
          // Anchor names a sentence not seen yet; hold it briefly.
          this.orphans.set(sayId, [...(this.orphans.get(sayId) ?? []), e]);
          this.enqueue(async () => {
            const held = this.orphans.get(sayId);
            if (held?.includes(e)) {
              this.orphans.set(sayId, held.filter((x) => x !== e));
              this.show(e);
            }
          });
        } else this.enqueue(async () => this.show(e));
        break;
      }
      case "clear":
        this.enqueue(async () => {
          await this.waitPen(0);
          this.board.clear();
        });
        break;
      case "await_student":
        this.enqueue(async () => {
          await this.waitPen(0);
          this.hooks.onAwait(e.prompt);
        });
        break;
    }
  }

  /** The stream has ended; report idle once everything has played. */
  end(): void {
    this.ended = true;
    this.enqueue(async () => {
      await this.waitPen(0);
    });
  }

  private async waitPen(maxLeft: number) {
    while (!this.abort.signal.aborted && this.board.busyFor() > maxLeft) await sleep(60);
  }

  /** Fetch the sound of the next sentence while this one is spoken. */
  private prepareNext() {
    if (!this.current) return;
    const next = [...this.says.values()].find((s) => !s.started);
    if (next) this.speaker.prepare?.(next.text);
  }

  private async speakEntry(entry: SayEntry) {
    // Don't run ahead of the pen by more than a moment.
    await this.waitPen(600);
    if (this.abort.signal.aborted) return;
    this.current = entry;
    entry.started = true;
    this.hooks.onCaption(entry.text, -1);
    this.prepareNext();
    await this.speaker.speak(
      entry.text,
      (i) => {
        entry.word = i;
        this.hooks.onCaption(entry.text, i);
        const ready = entry.pending.filter((p) => p.index <= i);
        entry.pending = entry.pending.filter((p) => p.index > i);
        ready.forEach((p) => this.show(p.e));
      },
      this.abort.signal,
    );
    entry.done = true;
    if (!this.abort.signal.aborted) {
      entry.pending.forEach((p) => this.show(p.e));
      entry.pending = [];
      this.spoken.push(entry.text);
    }
    this.current = null;
  }

  private enqueue(task: () => Promise<void>) {
    this.queue.push(task);
    if (!this.running) void this.run();
  }

  private async run() {
    this.running = true;
    while (this.queue.length && !this.abort.signal.aborted) {
      const task = this.queue.shift()!;
      try {
        await task();
      } catch {
        /* keep playing */
      }
    }
    this.running = false;
    if (this.ended && !this.abort.signal.aborted && this.queue.length === 0) this.hooks.onIdle();
  }

  /** Barge-in: stop talking now. Returns what was said, including the cut-off sentence. */
  stop(): string {
    const partial = this.current && this.current.word >= 0 ? this.current.text.split(/\s+/).slice(0, this.current.word + 1).join(" ") + "…" : "";
    this.abort.abort();
    this.speaker.stop();
    this.queue = [];
    return [...this.spoken, partial].filter(Boolean).join(" ");
  }

  get transcript(): string {
    return this.spoken.join(" ");
  }
}
