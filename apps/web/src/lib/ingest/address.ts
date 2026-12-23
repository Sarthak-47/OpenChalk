import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

/** Loopback, home and office networks, and the addresses cloud machines keep secrets on. */
export function isPrivate(ip: string): boolean {
  const v4 = /^(?:::ffff:)?(\d+)\.(\d+)\.\d+\.\d+$/i.exec(ip);
  if (v4) {
    const [a, b] = [Number(v4[1]), Number(v4[2])];
    return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b < 128) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b < 32) || (a === 192 && b === 168);
  }
  return /^(?:::1?$|f[cd]|fe[89ab]|::ffff:)/i.test(ip);
}

async function leadsInside(url: URL): Promise<boolean> {
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (isIP(host)) return isPrivate(host);
  const found = await lookup(host, { all: true }).catch(() => []);
  return found.some((a) => isPrivate(a.address));
}

/**
 * Fetch a link the student gave. A page on the open web may not send us on to
 * an address inside this computer or its network.
 */
export async function fetchLink(url: string, init: RequestInit, inside = leadsInside, get: typeof fetch = fetch): Promise<Response> {
  let at = new URL(url);
  if (await inside(at)) throw new Error("That link points at this computer or your own network. Save the page as a PDF and add the file instead.");
  for (let hop = 0; hop < 8; hop++) {
    const res = await get(at.href, { ...init, redirect: "manual" });
    const next = res.status >= 300 && res.status < 400 ? res.headers.get("location") : null;
    if (!next) return res;
    await res.body?.cancel();
    at = new URL(next, at);
    if (!/^https?:$/.test(at.protocol) || (await inside(at))) throw new Error("That link leads to an address OpenChalk does not open.");
  }
  throw new Error("That link sends us round in circles.");
}
