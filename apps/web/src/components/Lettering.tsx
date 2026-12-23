"use client";

import { useEffect } from "react";
import { useLocal } from "@/lib/useLocal";

const KEY = "openchalk:plain-lettering";

/** Puts the student's choice of lettering on the page. */
export function Lettering() {
  const [plain] = useLocal(KEY, false);
  useEffect(() => {
    document.documentElement.toggleAttribute("data-plain", plain);
  }, [plain]);
  return null;
}

export function LetteringChoice() {
  const [plain, setPlain] = useLocal(KEY, false);
  return (
    <label className="check">
      <input type="checkbox" checked={plain} onChange={(e) => setPlain(e.target.checked)} /> Plain lettering instead of handwriting
    </label>
  );
}
