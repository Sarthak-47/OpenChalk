/**
 * OpenChalk has no login: whoever can reach it can read the library. So it
 * answers only on this computer's own names, and only its own pages may
 * change anything. This stops other devices, and websites that try to reach
 * localhost through the browser (cross-site requests, DNS rebinding).
 */

const LOCAL = /^(?:localhost|127\.0\.0\.1|\[::1\]|[\w-]+\.localhost)(?::\d+)?$/i;

/** Extra host names, for people who run it behind their own login: OPENCHALK_ALLOWED_HOSTS=study.example.org */
const extra = () => (process.env.OPENCHALK_ALLOWED_HOSTS ?? "").split(",").map((h) => h.trim().toLowerCase()).filter(Boolean);

function allowed(host: string): boolean {
  const h = host.toLowerCase();
  return LOCAL.test(h) || extra().some((x) => x === h || x === h.replace(/:\d+$/, ""));
}

/** Why this request is refused, or null when it is fine. */
export function refusal(method: string, headers: Headers): string | null {
  if (!allowed(headers.get("host") ?? "")) return "OpenChalk only answers on this computer. To use another address, set OPENCHALK_ALLOWED_HOSTS.";
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") return null;
  const origin = headers.get("origin");
  if (origin) {
    let host = "";
    try {
      host = new URL(origin).host;
    } catch {
      /* "null" and the like */
    }
    if (!allowed(host)) return "This request came from another website.";
  }
  const site = headers.get("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none") return "This request came from another website.";
  return null;
}

/** For routes that take large uploads and so skip the proxy. */
export function refuse(req: Request): Response | null {
  const why = refusal(req.method, req.headers);
  return why ? Response.json({ error: why }, { status: 403 }) : null;
}
