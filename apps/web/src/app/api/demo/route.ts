import { getDb } from "@/lib/db";
import { createDemoSet } from "@/lib/demo";

/** Create a ready-made study set and return its id. No page offers it: the app and website tests start from it. */
export async function POST() {
  return Response.json({ id: createDemoSet(getDb()) });
}
