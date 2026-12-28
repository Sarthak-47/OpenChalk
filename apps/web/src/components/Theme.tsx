"use client";

import { useEffect, useSyncExternalStore } from "react";
import { Icon } from "@/components/Icon";
import { useLocal } from "@/lib/useLocal";

type Choice = "" | "light" | "dark";
/** Also read by public/theme.js. */
const KEY = "openchalk:theme";
const CHOICES: [Choice, string][] = [["", "Same as this computer"], ["light", "Light"], ["dark", "Dark"]];

/** Puts the student's choice of colours on the page. */
export function Theme() {
  const [theme] = useLocal<Choice>(KEY, "");
  useEffect(() => {
    if (theme) document.documentElement.dataset.theme = theme;
    else delete document.documentElement.dataset.theme;
  }, [theme]);
  return null;
}

const watchDark = (f: () => void) => {
  const m = matchMedia("(prefers-color-scheme: dark)");
  m.addEventListener("change", f);
  return () => m.removeEventListener("change", f);
};

/** From light to dark and back, one press. */
export function ThemeButton() {
  const [theme, setTheme] = useLocal<Choice>(KEY, "");
  const system = useSyncExternalStore(watchDark, () => matchMedia("(prefers-color-scheme: dark)").matches, () => false);
  const dark = theme ? theme === "dark" : system;
  const says = dark ? "Light colours" : "Dark colours";
  return <button className="ib" aria-label={says} title={says} onClick={() => setTheme(dark ? "light" : "dark")}><Icon name={dark ? "sun" : "moon"} /></button>;
}

export function ThemeChoice() {
  const [theme, setTheme] = useLocal<Choice>(KEY, "");
  return (
    <div className="segmented" role="group" aria-label="Colours">
      {CHOICES.map(([value, name]) => <button key={value} aria-pressed={theme === value} onClick={() => setTheme(value)}>{name}</button>)}
    </div>
  );
}
