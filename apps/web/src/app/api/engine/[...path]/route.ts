import { refuse } from "@/lib/guard";
import { jsonError } from "@/lib/http";
import { engineUrl } from "@/lib/settings";

/**
 * Same-origin proxy to the local OpenChalk engine (speech and SymPy), so the
 * browser never needs to reach another port.
 */
const ALLOWED = new Set(["health", "tts", "stt", "math/equivalent", "voices"]);

async function forward(req: Request, path: string[]) {
  const refused = refuse(req);
  if (refused) return refused;
  const p = path.join("/");
  if (!ALLOWED.has(p)) return jsonError("Unknown engine route", 404);
  try {
    const res = await fetch(`${engineUrl()}/${p}`, {
      method: req.method,
      headers: { "content-type": req.headers.get("content-type") ?? "application/json" },
      body: req.method === "GET" ? undefined : await req.arrayBuffer(),
      signal: AbortSignal.timeout(60_000),
    });
    return new Response(res.body, { status: res.status, headers: { "content-type": res.headers.get("content-type") ?? "application/json" } });
  } catch {
    return jsonError("The local engine is not running.", 503);
  }
}

type Ctx = { params: Promise<{ path: string[] }> };
export async function GET(req: Request, { params }: Ctx) {
  return forward(req, (await params).path);
}
export async function POST(req: Request, { params }: Ctx) {
  return forward(req, (await params).path);
}
