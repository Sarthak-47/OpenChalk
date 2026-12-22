"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useSyncExternalStore } from "react";
import { Icon } from "@/components/Icon";
import { taskHref, tickOff, type DayTask } from "@/components/TaskList";
import { again, chunkOf, clock, FOCUS_KEY, leftOf, startFocus, togglePause, type Focus } from "@/lib/focus";
import { useLocal, writeLocal } from "@/lib/useLocal";

const everySecond = (cb: () => void) => {
  const t = setInterval(cb, 250);
  return () => clearInterval(t);
};
const second = () => Math.floor(Date.now() / 1000);

/** Two soft notes. Silent if the browser does not allow sound yet. */
function chime() {
  try {
    const ctx = new AudioContext();
    [660, 880].forEach((hz, i) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.frequency.value = hz;
      g.gain.setValueAtTime(0.0001, ctx.currentTime + i * 0.25);
      g.gain.exponentialRampToValueAtTime(0.12, ctx.currentTime + i * 0.25 + 0.04);
      g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + i * 0.25 + 0.6);
      o.connect(g).connect(ctx.destination);
      o.start(ctx.currentTime + i * 0.25);
      o.stop(ctx.currentTime + i * 0.25 + 0.65);
    });
    setTimeout(() => void ctx.close(), 1500);
  } catch {
    // No sound is fine: the bar says it too.
  }
}

/** Shown on every page while a focus session runs. The menus are hidden until it ends. */
export function FocusBar() {
  const [focus, setFocus] = useLocal<Focus | null>(FOCUS_KEY, null);
  useSyncExternalStore(everySecond, second, () => 0);
  const path = usePathname();
  // eslint-disable-next-line react-hooks/purity -- re-rendered every second by the clock above
  const now = Date.now();
  const left = focus ? leftOf(focus, now) : 0;
  const over = Boolean(focus) && left === 0;
  const wasRunning = useRef(false);
  useEffect(() => {
    if (over && wasRunning.current) chime();
    wasRunning.current = Boolean(focus) && !over;
  }, [over, focus]);

  if (!focus) return null;
  const away = focus.mode === "work" && path !== focus.href.split("?")[0];
  const work = (minutes: number) => setFocus(again(focus, "work", minutes, Date.now()));
  const finish = () => {
    if (focus.task) tickOff(focus.task);
    setFocus(null);
  };
  return (
    <div className="focus-bar" role="region" aria-label="Focus">
      <span className="clock-face nums" aria-hidden="true">{clock(left)}</span>
      <p aria-live="polite">
        {focus.mode === "break" ? (over ? "Break over. Ready for another go?" : "On a break. Stand up, drink some water.") : over ? `Time is up on: ${focus.title}` : focus.title}
      </p>
      <div className="row">
        {away && !over && <Link className="btn" href={focus.href}>Back to it</Link>}
        {over ? (
          focus.mode === "break" ? (
            <button className="primary" onClick={() => work(15)}>15 more minutes</button>
          ) : (
            <>
              <button onClick={() => work(5)}>5 more minutes</button>
              <button onClick={() => setFocus(again(focus, "break", 5, Date.now()))}>Take a break</button>
            </>
          )
        ) : (
          <button className="ghost" onClick={() => setFocus(togglePause(focus, Date.now()))}>{focus.endsAt === null ? "Carry on" : "Pause"}</button>
        )}
        {focus.mode === "work" && <button className={over ? "primary" : "ghost"} onClick={finish}><Icon name="check" /> Done</button>}
        <button className="ghost icon-only" aria-label="Leave focus" title="Leave focus" onClick={() => setFocus(null)}><Icon name="cross" /></button>
      </div>
    </div>
  );
}

/** Start a planned task with everything else out of the way. */
export function FocusButton({ task }: { task: DayTask }) {
  const router = useRouter();
  const minutes = chunkOf(task.task.minutes);
  const href = taskHref(task);
  return (
    <button
      onClick={() => {
        writeLocal(FOCUS_KEY, startFocus({ title: task.task.title, href, task: { setId: task.setId, date: task.date, kind: task.task.kind } }, minutes, Date.now()));
        router.push(href);
      }}
    >
      <Icon name="focus" /> Focus for {minutes} min
    </button>
  );
}
