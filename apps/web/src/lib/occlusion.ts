import type { DatabaseSync } from "node:sqlite";
import { fromBase64 } from "./bytes";
import { insertCards } from "./cards";
import type { Box, Occlusion } from "./occlusion-shared";

/** Picture cards: cover the labels of a diagram and recall one at a time. */

const MIMES = ["image/jpeg", "image/png", "image/webp"];

export function saveImage(db: DatabaseSync, setId: string, dataUrl: string): string {
  const m = /^data:([a-z/+.-]+);base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
  if (!m || !MIMES.includes(m[1])) throw new Error("Use a JPEG, PNG or WebP picture.");
  const id = crypto.randomUUID();
  db.prepare("INSERT INTO images (id, study_set_id, mime, data) VALUES (?, ?, ?, ?)").run(id, setId, m[1], fromBase64(m[2]));
  return id;
}

export function getImage(db: DatabaseSync, id: string): { mime: string; data: Uint8Array } | null {
  const row = db.prepare("SELECT mime, data FROM images WHERE id = ?").get(id) as { mime: string; data: Uint8Array } | undefined;
  return row ? { mime: row.mime, data: row.data } : null;
}

/** One card per labelled box. The other boxes stay covered, so they give nothing away. */
export function addOcclusionCards(db: DatabaseSync, setId: string, title: string, dataUrl: string, boxes: (Box & { label: string })[]): number {
  db.exec("BEGIN");
  try {
    const image = saveImage(db, setId, dataUrl);
    const shapes = boxes.map(({ x, y, w, h }) => ({ x, y, w, h }));
    const n = insertCards(
      db,
      setId,
      boxes.map((b, i) => ({
        kind: "occlusion" as const,
        front: title,
        back: b.label,
        tag: title,
        occlusion: { image, boxes: shapes, target: i } satisfies Occlusion,
        origin: "manual" as const,
        status: "active" as const,
      })),
    );
    db.exec("COMMIT");
    return n;
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}
