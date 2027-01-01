import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import { toBase64 } from "./bytes";
import { insertCards, listCards } from "./cards";
import { pictureMark, picturesIn, withPictures } from "./pictures";
import { addSource, createStudySet, deleteStudySet, getArtifact, getStudySet, listSources, saveArtifact, setSourcePaper, sourceChunks } from "./db";
import { NOTE_LEVELS } from "./generate";
import { HOSTS, type Host } from "./podcast-shared";
import { getImage, saveImage } from "./occlusion";

/**
 * Share a subject as one file, with no account and no server. A file from
 * someone else is checked field by field: anything not described here is
 * dropped, and nothing personal is ever written into one.
 */

const VERSION = 1;
export const MAX_FILE = 250_000_000;

const line = z.string().max(2_000);
const text = z.string().max(20_000);
const Cite = z.object({ chunkId: z.string().max(100), source: line, locator: line, quote: text, verified: z.boolean() }).nullable();
const unit = z.number().min(0).max(1);

export const ARTIFACTS = {
  notes: z.object({
    level: z.enum(Object.keys(NOTE_LEVELS) as [string, ...string[]]),
    generatedAt: line,
    sections: z.array(z.object({ heading: line, points: z.array(z.object({ text, citation: Cite })).max(500) })).max(500),
  }),
  formulas: z.object({
    generatedAt: line,
    formulas: z.array(z.object({ name: line, latex: text, variables: z.array(z.object({ symbol: line, meaning: line, unit: line })).max(50), conditions: text, citation: Cite })).max(1000),
  }),
  quiz: z.object({
    generatedAt: line,
    questions: z
      .array(
        z.discriminatedUnion("type", [
          z.object({ type: z.literal("mcq"), id: line, question: text, options: z.array(text).min(2).max(8), answer: z.number().int().min(0).max(7), explanations: z.array(text).max(8), citation: Cite }),
          z.object({ type: z.literal("blank"), id: line, sentence: text, answer: line, accept: z.array(line).max(20), citation: Cite }),
        ]),
      )
      .max(500),
  }),
  mindmap: z.object({
    generatedAt: line,
    branches: z.array(z.object({ label: line, children: z.array(z.object({ label: line, detail: text, citation: Cite })).max(20) })).max(20),
  }),
  podcast: z.object({
    title: line,
    minutes: z.number().min(0).max(600),
    focus: line.optional(),
    lines: z.array(z.object({ host: z.enum(Object.keys(HOSTS) as [Host, ...Host[]]), text, formula: line.optional(), citation: Cite })).min(1).max(2000),
    recalls: z.array(z.object({ after: z.number().int().min(0), question: text, answer: text, formula: line.optional(), topic: line.optional(), citation: Cite })).max(200).optional(),
    generatedAt: line,
  }),
  exammap: z.object({
    generatedAt: line,
    papers: z
      .array(
        z.object({
          sourceId: line,
          name: line,
          questions: z.array(z.object({ number: line, text, marks: z.number().min(0).max(1000).nullable(), locator: line, topic: line, moved: z.boolean().optional() })).max(500),
        }),
      )
      .max(100),
    cardTopics: z.record(line, line).optional(),
  }),
} as const;
type Kind = keyof typeof ARTIFACTS;
const KINDS = Object.keys(ARTIFACTS) as Kind[];

const Shared = z.object({
  app: z.literal("openchalk"),
  version: z.literal(VERSION),
  title: z.string().trim().min(1).max(200),
  subject: z.string().max(200).nullable(),
  sources: z
    .array(z.object({ id: line, kind: line, name: line, paper: z.boolean(), chunks: z.array(z.object({ id: line, locator: line, text: z.string().max(100_000) })).max(20_000) }))
    .max(500),
  artifacts: z.object(ARTIFACTS).partial(),
  cards: z
    .array(
      z.object({
        kind: z.enum(["basic", "cloze", "derivation", "occlusion"]),
        front: text,
        back: text,
        steps: z.array(text).max(60).nullable(),
        tag: line.nullable(),
        citation: Cite,
        occlusion: z.object({ image: line, boxes: z.array(z.object({ x: unit, y: unit, w: unit, h: unit })).min(1).max(60), target: z.number().int().min(0).max(59) }).nullable(),
      }),
    )
    .max(20_000),
  /** Pictures used by picture cards, as data URLs. */
  images: z.record(line, z.string().max(15_000_000)),
});
export type Shared = z.infer<typeof Shared>;

export function exportSet(db: DatabaseSync, setId: string, opts: { sources: boolean }): Shared {
  const set = getStudySet(db, setId);
  if (!set) throw new Error("Study set not found.");
  // Cards made from mistakes say what this student got wrong. They stay here.
  const cards = listCards(db, setId, "active").filter((c) => c.origin !== "mistake");
  const images: Record<string, string> = {};
  for (const c of cards) {
    for (const id of c.occlusion ? [c.occlusion.image] : [...picturesIn(c.front), ...picturesIn(c.back)]) {
      const img = images[id] ? null : getImage(db, id);
      if (img) images[id] = `data:${img.mime};base64,${toBase64(img.data)}`;
    }
  }
  const artifacts: Shared["artifacts"] = {};
  for (const kind of KINDS) {
    if (kind === "exammap" && !opts.sources) continue; // it is made of the papers' own questions
    const ok = ARTIFACTS[kind].safeParse(getArtifact(db, setId, kind));
    if (ok.success) Object.assign(artifacts, { [kind]: ok.data });
  }
  return Shared.parse({
    app: "openchalk",
    version: VERSION,
    title: set.title,
    subject: set.subject,
    sources: opts.sources
      ? listSources(db, setId).map((s) => ({ id: s.id, kind: s.kind, name: s.name, paper: Boolean(s.is_paper), chunks: sourceChunks(db, s.id).map((c) => ({ id: c.id, locator: c.locator, text: c.text })) }))
      : [],
    artifacts,
    cards: cards.map(({ kind, front, back, steps, tag, citation, occlusion }) => ({ kind, front, back, steps, tag, citation, occlusion })),
    images,
  });
}

/** Point every citation at the new copies of its passage. */
function relink<T>(value: T, chunks: Map<string, string>): T {
  return JSON.parse(JSON.stringify(value), (key, v) => (key === "chunkId" ? (chunks.get(v) ?? "") : v)) as T;
}

export function importSet(db: DatabaseSync, json: string): string {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    throw new Error("This is not an OpenChalk file.");
  }
  if ((raw as { app?: unknown } | null)?.app !== "openchalk") throw new Error("This is not an OpenChalk file.");
  if (Number((raw as { version?: unknown }).version) > VERSION) throw new Error("This file is from a newer version of OpenChalk. Update yours, then try again.");
  const parsed = Shared.safeParse(raw);
  if (!parsed.success) throw new Error("This file is damaged or has been changed, so it was not added.");
  const file = parsed.data;

  const set = createStudySet(db, file.title, file.subject);
  try {
    const chunks = new Map<string, string>();
    const sources = new Map<string, string>();
    for (const s of file.sources) {
      const added = addSource(db, set.id, s.kind, s.name, s.chunks);
      setSourcePaper(db, added.id, s.paper);
      sources.set(s.id, added.id);
      sourceChunks(db, added.id).forEach((c, i) => chunks.set(s.chunks[i].id, c.id));
    }
    for (const kind of KINDS) {
      const value = file.artifacts[kind];
      if (!value) continue;
      const mine = relink(value, chunks);
      if ("papers" in mine) mine.papers = mine.papers.flatMap((p) => (sources.has(p.sourceId) ? [{ ...p, sourceId: sources.get(p.sourceId)! }] : []));
      saveArtifact(db, set.id, kind, mine);
    }
    const images = new Map(Object.entries(file.images).map(([id, url]) => [id, saveImage(db, set.id, url)]));
    insertCards(
      db,
      set.id,
      relink(file.cards, chunks).flatMap((c) => {
        const o = c.occlusion;
        if (c.kind === "occlusion" && (!o || !images.has(o.image) || o.target >= o.boxes.length)) return [];
        const own = (s: string) => withPictures(s, (id, words) => (images.has(id) ? pictureMark(images.get(id)!, words) : words));
        return [{ ...c, front: own(c.front), back: own(c.back), steps: c.steps ?? undefined, tag: c.tag ?? undefined, occlusion: c.kind === "occlusion" && o ? { ...o, image: images.get(o.image)! } : null, origin: "manual" as const, status: "active" as const }];
      }),
    );
    return set.id;
  } catch (e) {
    deleteStudySet(db, set.id);
    throw e;
  }
}
