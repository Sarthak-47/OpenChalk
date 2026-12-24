"use client";

import { useEffect } from "react";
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

export function ThemeChoice() {
  const [theme, setTheme] = useLocal<Choice>(KEY, "");
  return (
    <div className="segmented" role="group" aria-label="Colours">
      {CHOICES.map(([value, name]) => <button key={value} aria-pressed={theme === value} onClick={() => setTheme(value)}>{name}</button>)}
    </div>
  );
}
