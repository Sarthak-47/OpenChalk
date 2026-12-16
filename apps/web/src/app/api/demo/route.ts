import { getDb } from "@/lib/db";
import { createDemoSet } from "@/lib/demo";

/** Create the ready-made demo study set and return its id. */
export async function POST() {
  return Response.json({ id: createDemoSet(getDb()) });
}
