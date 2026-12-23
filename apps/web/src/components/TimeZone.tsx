"use client";

import { useEffect } from "react";

/** Tells the server which day it is here. */
export function TimeZone() {
  useEffect(() => {
    document.cookie = `tz=${encodeURIComponent(Intl.DateTimeFormat().resolvedOptions().timeZone)}; path=/; max-age=31536000; samesite=lax`;
  }, []);
  return null;
}
