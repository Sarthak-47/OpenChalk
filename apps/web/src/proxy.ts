import { NextResponse, type NextRequest } from "next/server";
import { refusal } from "@/lib/guard";

export function proxy(req: NextRequest) {
  const why = refusal(req.method, req.headers);
  return why ? NextResponse.json({ error: why }, { status: 403 }) : NextResponse.next();
}

export const config = {
  // Uploads check for themselves: a proxy would hold the whole file in memory.
  matcher: ["/((?!_next/static|api/import|api/backup|api/engine|api/sets/[^/]+/sources|api/sets/[^/]+/cards/import).*)"],
};
