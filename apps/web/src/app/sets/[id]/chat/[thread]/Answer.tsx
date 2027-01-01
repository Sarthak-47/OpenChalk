"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Board, useBoard } from "@/components/board/Board";
import { boardFonts } from "@/components/board/writing";
import { Icon } from "@/components/Icon";
import { toast } from "@/components/Toast";
import { keepProgram } from "@/lib/code/open";
import { looksLikePython } from "@/lib/code/words";
import { Md } from "@/components/Md";
import { LivePlayer } from "@/lib/live/player";
import { BrowserSpeaker, EngineSpeaker, SilentSpeaker } from "@/lib/live/speaker";
import type { Turn } from "@/lib/tutor/turns";
import type { BoardDraw } from "@/lib/whiteboard/shapes";
import type { BoardEvent } from "@/lib/whiteboard/events";
import { describeDraw } from "@/lib/whiteboard/ink";

export type ShownTurn = Turn & {
  /** Still being written. */
  live?: boolean;
  verdict?: string;
  error?: string;
};

const VERDICT_WORDS: Record<string, string> = { right: "That's right.", ahead: "Right, and a step ahead.", partly: "Partly right.", wrong: "Not quite." };
const NONE: BoardEvent[] = [];
/** The Python in an answer, when there is some worth running: the longest piece of it. */
function pythonIn(turn: Turn): string | undefined {
  const pieces = turn.text !== undefined
    ? [...turn.text.matchAll(/```(\w*)\n([\s\S]*?)```/g)].map((m) => [m[2], m[1]])
    : (turn.events ?? []).flatMap((e) => (e.t === "draw" && e.shape === "code" ? [[e.code, ""]] : []));
  return pieces.filter(([code, lang]) => looksLikePython(code, lang)).map(([code]) => code.trimEnd()).sort((a, b) => b.length - a.length)[0];
}

function WatchCode({ code }: { code: string }) {
  const router = useRouter();
  return <button onClick={() => keepProgram(code).then((to) => router.push(to)).catch((e) => toast((e as Error).message))}><Icon name="play" /> Watch the code run</button>;
}
const maths = (p: string) => (p.includes("$") ? p : p.replace(/\b([A-Za-z])_(\w{1,3})\b/g, "$$$1_{$2}$$"));

/** One answer: drawn stroke by stroke while it is explained, or already on the board when it is an old one. */
export function Answer({ turn, voice, tts, onQuiet, cut }: {
  turn: ShownTurn;
  voice: boolean;
  tts: boolean;
  /** The pen has stopped, so the student can go on. */
  onQuiet?: () => void;
  /** Filled in with a way to stop it, which gives back what was said. */
  cut?: React.RefObject<(() => string) | null>;
}) {
  /** Old answers are shown whole. "Draw it again" plays them. */
  const [run, setRun] = useState({ n: 0, play: Boolean(turn.live) });
  const [playing, setPlaying] = useState(Boolean(turn.live));
  const code = turn.live ? undefined : pythonIn(turn);
  if (turn.text !== undefined) return turn.text ? <div className="answer"><Md text={turn.text} />{code && <div className="replies"><WatchCode code={code} /></div>}</div> : <p className="answer muted"><span className="spinner" /> Thinking…</p>;
  const events = turn.events ?? [];
  const drawn = events.some((e) => e.t === "draw");
  return (
    <div className="answer">
      <Drawn
        key={run.n} turn={turn} play={run.play} voice={voice} tts={tts} cut={cut}
        onQuiet={() => {
          setPlaying(false);
          onQuiet?.();
        }}
      />
      {!turn.live && drawn && (
        <div className="replies">
          {playing
            ? <button onClick={() => { setPlaying(false); setRun({ n: run.n + 1, play: false }); onQuiet?.(); }}>Show it all now</button>
            : <button onClick={() => { setPlaying(true); setRun({ n: run.n + 1, play: true }); }}><Icon name="again" /> Draw it again</button>}
          {!playing && code && <WatchCode code={code} />}
        </div>
      )}
    </div>
  );
}

function Drawn({ turn, play, voice, tts, onQuiet, cut }: { turn: ShownTurn; play: boolean; voice: boolean; tts: boolean; onQuiet: () => void; cut?: React.RefObject<(() => string) | null> }) {
  const { api, items, marks, pages } = useBoard();
  const events = turn.events ?? NONE;
  const [said, setSaid] = useState<string[]>([]);
  const [talking, setTalking] = useState(play);
  const [asked, setAsked] = useState("");
  const player = useRef<LivePlayer | null>(null);
  const fed = useRef(0);
  const closed = useRef(false);
  const quiet = useRef(onQuiet);
  useEffect(() => {
    quiet.current = onQuiet;
  });

  useEffect(() => {
    api.still(!play || matchMedia("(prefers-reduced-motion: reduce)").matches);
    if (!play) {
      let on = true;
      void boardFonts().then(() => {
        if (!on) return;
        for (const e of events) {
          if (e.t === "draw") api.draw(e as BoardDraw);
          else if (e.t === "annotate") api.annotate(e);
          else if (e.t === "clear") api.clear();
        }
      });
      return () => {
        on = false;
      };
    }
    fed.current = 0;
    closed.current = false;
    const p = new LivePlayer(api, !voice ? new SilentSpeaker() : tts ? new EngineSpeaker() : new BrowserSpeaker(null), {
      onCaption: (text, word) => {
        if (word < 0) setSaid((s) => [...s, text]);
      },
      onAwait: setAsked,
      onIdle: () => {
        setTalking(false);
        quiet.current();
      },
    });
    player.current = p;
    if (cut) cut.current = () => p.stop();
    return () => {
      p.stop();
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- one run of the player; a new one gets a new key

  useEffect(() => {
    const p = player.current;
    if (!play || !p) return;
    for (; fed.current < events.length; fed.current++) p.push(events[fed.current]);
    if (!turn.live && !closed.current) {
      closed.current = true;
      p.end();
    }
  }, [events, turn.live, play]);

  const lines = play ? said : events.flatMap((e) => (e.t === "say" ? [e.text] : []));
  const question = play ? asked : (events.find((e) => e.t === "await_student") as { prompt: string } | undefined)?.prompt;
  const board = turn.live || events.some((e) => e.t === "draw");
  return (
    <>
      {board && (
        <div className="slate">
          <div className="board-view"><Board items={items} marks={marks} /></div>
          <ol className="sr-only" aria-label="On the board">{items.filter((i) => i.draw.shape !== "arrow").map((i) => <li key={i.id}>{describeDraw(i.draw)}</li>)}</ol>
          {pages.count > 1 && (
            <nav className="pages" aria-label="Boards">
              <button className="ghost" disabled={pages.at === 0} onClick={() => pages.go(pages.at - 1)}>Previous</button>
              <span className="nums small">Board {pages.at + 1} of {pages.count}</span>
              <button className="ghost" disabled={pages.at >= pages.count - 1} onClick={() => pages.go(pages.at + 1)}>Next</button>
            </nav>
          )}
        </div>
      )}
      {board && <p className="swipe small muted">Swipe the board to see the rest of it.</p>}
      <div className="said" aria-live={play ? "polite" : undefined}>
        {turn.live && !events.length && <span className="muted"><span className="spinner" /> Thinking about where to start…</span>}
        {VERDICT_WORDS[turn.verdict ?? ""] && <strong className="verdict">{VERDICT_WORDS[turn.verdict!]} </strong>}
        {lines.map((t, i) => <span key={i} className={talking && i === lines.length - 1 ? "now" : undefined}><Md text={t} inline /> </span>)}
      </div>
      {question && <p className="turn" style={{ margin: "0 2px 14px" }}>Your turn: <Md text={maths(question)} inline /></p>}
    </>
  );
}
