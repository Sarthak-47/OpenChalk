/** The video a link points at, or null for any other link. */
export function youtubeId(url: string): string | null {
  try {
    const u = new URL(url);
    const host = u.hostname.replace(/^www\.|^m\./, "");
    if (host === "youtu.be") return u.pathname.slice(1, 12) || null;
    if (host === "youtube.com" || host === "music.youtube.com") {
      if (u.pathname === "/watch") return u.searchParams.get("v");
      const m = /^\/(shorts|embed|live)\/([\w-]{11})/.exec(u.pathname);
      return m?.[2] ?? null;
    }
  } catch {
    /* not a URL */
  }
  return null;
}
