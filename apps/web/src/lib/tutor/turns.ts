import type { DatabaseSync } from "node:sqlite";
import { tutorThread } from "../db";
import { parseEventLine, type BoardEvent } from "../whiteboard/events";
import { enrich } from "../whiteboard/enrich";
import { TurnIds } from "./live-turn";

/** One question and its answer, as the chat page shows them. */
export interface Turn {
  id: number;
  user: string;
  /** An answer on the board. */
  events?: BoardEvent[];
  /** An answer in writing. */
  text?: string;
}

/** The events of an answer that was drawn, ready to be drawn again. Null for one that was written. */
export function drawnEvents(content: string, turn: number): BoardEvent[] | null {
  if (!content.trimStart().startsWith("{")) return null;
  const events = content.split("\n").map((l) => parseEventLine(l.trim())).filter((e): e is BoardEvent => e !== null);
  if (!events.length) return null;
  const ids = new TurnIds(turn, new Set());
  return events.flatMap((e) => {
    // The answer to the open question stays on the server.
    if (e.t === "await_student") return [{ t: e.t, prompt: e.prompt }];
    const placed = ids.apply(e);
    return placed ? [enrich(placed)] : [];
  });
}

export function turnsOf(messages: { role: string; content: string }[]): Turn[] {
  const out: Turn[] = [];
  for (const m of messages) {
    if (m.role === "user") {
      out.push({ id: out.length + 1, user: m.content });
      continue;
    }
    let last = out.at(-1);
    if (!last || last.events || last.text) out.push((last = { id: out.length + 1, user: "" }));
    const events = drawnEvents(m.content, last.id);
    if (events) last.events = events;
    else last.text = m.content;
  }
  return out;
}

export const threadTurns = (db: DatabaseSync, setId: string, thread: string) => turnsOf(tutorThread(db, setId, thread));

/** A written answer in the form the board tutor writes in, so that it does not fall into prose after one. */
export const asEvents = (content: string) => (content.trimStart().startsWith("{") ? content : JSON.stringify({ t: "say", id: "s1", text: content }));
