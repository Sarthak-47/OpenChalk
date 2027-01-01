import { z } from "zod";
import { WHYS } from "./mistakes-shared";
import { ARTIFACTS } from "./share";
import type { Db, Row } from "./db/types";
import { SCHEMA_VERSION, stableId } from "./db/migrate";

/**
 * .openchalk-backup: gzip of one JSON value per line.
 *   line 1   {"app":"openchalk","kind":"backup","format":1,"schema":4,"createdAt":"…","device":"…"}
 *   rows     ["cards",{…}]      parents before children
 *   last     {"end":true,"rows":123}
 * Settings are never read, so an API key cannot get in.
 */

export const FORMAT = 1;
export const LIMITS = { packed: 600_000_000, unpacked: 1_200_000_000, line: 29_000_000, rows: 2_000_000 };

const id = z.string().regex(/^[\w:.-]{1,100}$/);
const line = z.string().max(2_000);
const text = z.string().max(100_000);
const time = z.string().max(40).refine((t) => Number.isFinite(ms(t)));
const unit = z.number().min(0).max(1);
const day = z.number().min(0).max(1e7);

/** Text columns that hold JSON: parsed, checked, and written back clean. */
const json = (shape: z.ZodType, max = 200_000) =>
  z.string().max(max).transform((s, ctx) => {
    try {
      const r = shape.safeParse(JSON.parse(s));
      if (r.success) return JSON.stringify(r.data);
    } catch { /* falls through */ }
    ctx.addIssue("bad JSON");
    return z.NEVER;
  });

const Cite = z.object({ chunkId: z.string().max(100), source: line, locator: line, quote: text, verified: z.boolean() }).nullable();
const Learned = z.object({
  due: time, stability: day, difficulty: z.number().min(0).max(10), elapsed_days: day.optional(), scheduled_days: day,
  learning_steps: z.number().int().min(0).max(100).optional(), reps: z.number().int().min(0).max(1e6), lapses: z.number().int().min(0).max(1e6),
  state: z.number().int().min(0).max(3), last_review: time.optional(),
});
const Fsrs = Learned.extend({ base: Learned.optional() });
const Box = z.object({ x: unit, y: unit, w: unit, h: unit });
const Occlusion = z.object({ image: id, boxes: z.array(Box).min(1).max(60), target: z.number().int().min(0).max(59) }).nullable();
const Artifact = z.record(z.string(), z.json());

const Test = z.looseObject({
  questions: z.array(z.looseObject({ id: line, question: text, marks: z.number(), scheme: z.array(z.looseObject({ point: text, marks: z.number() })), citation: Cite })).max(500),
});
const SHAPES: Record<string, z.ZodType> = {
  ...ARTIFACTS,
  exam: z.looseObject({
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    minutesPerDay: z.number().min(1).max(1440),
    mockMinutes: z.number().min(1).max(1440),
    startedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    triage: z.looseObject({ follow: z.boolean(), known: z.array(line).max(1000) }).optional(),
  }),
  test: Test,
  mock: Test.extend({ generatedAt: line, minutes: z.number().min(1).max(1440) }),
  syllabus: z.looseObject({ units: z.array(z.looseObject({ title: line, hours: z.number().optional(), topics: z.array(line).max(200) })).max(100), done: z.array(line).max(5000) }),
  gate: z.looseObject({
    generatedAt: line,
    minutes: z.number().min(1).max(1440),
    questions: z.array(z.discriminatedUnion("type", [
      z.looseObject({ type: z.literal(["one", "many"]), id: line, question: text, marks: z.number(), options: z.array(text).length(4), answers: z.array(z.number().int().min(0).max(3)).min(1).max(4), explanations: z.array(text).length(4), citation: Cite }),
      z.looseObject({ type: z.literal("number"), id: line, question: text, marks: z.number(), unit: line, answer: z.number(), low: z.number(), high: z.number(), decimals: z.number().int().min(0).max(9), working: text, citation: Cite }),
    ])).min(1).max(100),
    done: z.looseObject({ answers: z.record(line, z.looseObject({ picked: z.array(z.number().int()).max(4).optional(), typed: line.optional(), unsure: z.boolean().optional() })), seconds: z.number(), cardsAdded: z.number() }).optional(),
  }),
  viva: z.looseObject({
    topic: line,
    startedAt: line,
    at: z.number().int().min(0),
    questions: z.array(z.looseObject({ question: text, easier: text, points: z.array(text).max(20), model: text, citation: Cite, exchanges: z.array(z.looseObject({ ask: text, answer: text.optional() })).min(1).max(20), said: z.array(z.enum(["full", "partly", "no"])).optional(), wrong: text.optional() })).min(1).max(50),
  }),
  teach: z.looseObject({ topic: line, thread: line, report: Artifact.optional() }),
};
/** Pages read these without checking, and a bad exam date would stop the home page. */
export function usableArtifact(kind: string, json: string): boolean {
  const shape = Object.hasOwn(SHAPES, kind) ? SHAPES[kind] : null;
  return !shape || shape.safeParse(JSON.parse(json)).success;
}
const KIND = /^(notes|formulas|quiz|mindmap|podcast|exammap|exam|test|mock|teach|viva|(tutor|summary|chat|work|slide):[\w:.-]{1,80})$/;

export const ROWS = {
  deletions: z.object({ kind: z.enum(["study_sets", "sources", "code_work"]), id, deleted_at: time }),
  study_sets: z.object({ id, title: z.string().min(1).max(500), subject: line.nullable(), created_at: time, updated_at: time }),
  sources: z.object({ id, study_set_id: id, kind: line, name: line, status: line, error: line.nullable(), is_paper: z.number().int().min(0).max(1), created_at: time }),
  chunks: z.object({ id, source_id: id, study_set_id: id, ord: z.number().int().min(0), locator: line, text }),
  images: z.object({ id, study_set_id: id, mime: z.enum(["image/jpeg", "image/png", "image/webp", "image/gif", "application/pdf"]), data: z.base64().max(28_000_000) }),
  artifacts: z.object({ study_set_id: id, kind: z.string().regex(KIND), json: json(Artifact, 10_000_000), updated_at: time }),
  cards: z.object({
    id, study_set_id: id, kind: z.enum(["basic", "cloze", "derivation", "occlusion"]), front: text, back: text,
    steps: json(z.array(text).max(60).nullable()).nullable(), tag: line.nullable(), citation: json(Cite).nullable(),
    status: z.enum(["suggested", "active", "rejected"]), origin: z.enum(["generated", "mistake", "manual"]),
    fsrs: json(Fsrs), due: time, occlusion: json(Occlusion).nullable(), created_at: time, updated_at: time,
  }),
  reviews: z.object({ uid: id, card_id: id, grade: z.enum(["again", "hard", "good", "easy"]), reviewed_at: time }),
  attempts: z.object({
    uid: id, study_set_id: id, activity: line, question: text, correct: z.number().int().min(0).max(1),
    confidence: z.number().int().min(1).max(5).nullable(), score: z.number().nullable(), created_at: time, updated_at: time,
    given: text.nullable(), expected: text.nullable(), why: z.enum(WHYS).nullable(),
  }),
  tutor_messages: z.object({ uid: id, study_set_id: id, thread: id, role: z.enum(["user", "assistant"]), content: z.string().max(1_000_000), created_at: time }),
  code_work: z.object({ id, code: text, passes: z.number().int().min(0).max(1e4), passed_at: time.nullable(), created_at: time, updated_at: time }),
  drill_tries: z.object({ uid: id, drill: id, level: z.number().int().min(1).max(3), number: z.number().int().min(1).max(1e9), correct: z.number().int().min(0).max(1), helped: z.number().int().min(0).max(1), created_at: time }),
};
export type Table = keyof typeof ROWS;
export const TABLES = Object.keys(ROWS) as Table[];
export type Rows = { [T in Table]: z.infer<(typeof ROWS)[T]>[] };

const Header = z.object({ app: z.literal("openchalk"), kind: z.literal("backup"), format: z.literal(FORMAT), schema: z.number().int().min(1), createdAt: time, device: id });
export type Header = z.infer<typeof Header>;

/** Both ways times are written in the library, as milliseconds. */
export function ms(t: string): number {
  return Date.parse(/Z|[+-]\d\d:\d\d$/.test(t) ? t : `${t.replace(" ", "T")}Z`);
}

/** Older rows, brought up one schema version at a time. Index 0 is 1 → 2. Versions 3 and 5 only added a table. */
const UPGRADE: ((t: Table, r: Row) => Row)[] = [
  (t, r) => {
    if (t === "study_sets" || t === "cards" || t === "attempts") r = { ...r, updated_at: r.updated_at ?? r.created_at };
    const key = { reviews: ["r", ["card_id", "reviewed_at", "grade"]], attempts: ["a", ["study_set_id", "activity", "question", "confidence", "created_at"]], tutor_messages: ["m", ["study_set_id", "thread", "role", "content", "created_at"]] }[t as string] as [string, string[]] | undefined;
    return key && !r.uid ? { ...r, uid: stableId(key[0], `${JSON.stringify(key[1].map((c) => r[c]))}#0`) } : r;
  },
  (_, r) => r,
  (t, r) => (t === "attempts" ? { given: null, expected: null, why: null, ...r } : r),
  (_, r) => r,
];

/* ---------- write ---------- */

function base64(b: Uint8Array): string {
  let s = "";
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
}
export const unbase64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

function* lines(db: Db, device: string, leftOut: (t: Table) => void): Generator<string> {
  yield JSON.stringify({ app: "openchalk", kind: "backup", format: FORMAT, schema: SCHEMA_VERSION, createdAt: new Date().toISOString(), device } satisfies Header);
  let rows = 0;
  for (const t of TABLES) {
    const cols = Object.keys(ROWS[t].shape).map((c) => (c === "updated_at" && t !== "artifacts" ? "COALESCE(updated_at, created_at) AS updated_at" : c));
    const order = t === "reviews" || t === "attempts" || t === "tutor_messages" ? "id" : "rowid";
    for (const r of db.prepare(`SELECT ${cols.join(", ")} FROM ${t} ORDER BY ${order}`).all()) {
      const row = t === "images" ? { ...r, data: base64(r.data) } : r;
      // The same check as on the way in, so a backup can always be read back.
      if (!ROWS[t].safeParse(row).success || (t === "artifacts" && !usableArtifact(r.kind, r.json))) {
        leftOut(t);
        continue;
      }
      rows++;
      yield JSON.stringify([t, row]);
    }
  }
  yield JSON.stringify({ end: true, rows });
}

/** `leftOut` is called for each row that does not fit the format. */
export async function writeBackup(db: Db, device: string, leftOut: (t: Table) => void = () => {}): Promise<Blob> {
  const enc = new TextEncoder();
  // Read inside one go, so the copy is of a single moment.
  const parts: Uint8Array<ArrayBuffer>[] = [];
  let buf = "";
  for (const l of lines(db, device, leftOut)) {
    buf += `${l}\n`;
    if (buf.length > 1_000_000) { parts.push(enc.encode(buf)); buf = ""; }
  }
  parts.push(enc.encode(buf));
  return new Response(new Blob(parts).stream().pipeThrough(new CompressionStream("gzip"))).blob();
}

/* ---------- read ---------- */

export class BadBackup extends Error {}
const DAMAGED = "This backup is damaged or incomplete, so nothing was changed.";

/** Unpacks with a running total, so a small file that unpacks to gigabytes is stopped early. */
async function* unpack(file: Blob, limits: typeof LIMITS): AsyncGenerator<string> {
  if (file.size > limits.packed) throw new BadBackup("This file is too large to be an OpenChalk backup.");
  const reader = file.stream().pipeThrough(new DecompressionStream("gzip")).getReader();
  const dec = new TextDecoder("utf-8", { fatal: true });
  let total = 0, rest: string[] = [], held = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.length;
      if (total > limits.unpacked) throw new BadBackup("This file is too large to be an OpenChalk backup.");
      const pieces = dec.decode(value, { stream: true }).split("\n");
      for (let i = 0; i < pieces.length; i++) {
        rest.push(pieces[i]);
        held += pieces[i].length;
        if (held > limits.line) throw new BadBackup(DAMAGED);
        if (i < pieces.length - 1) { yield rest.join(""); rest = []; held = 0; }
      }
    }
    if (held) throw new BadBackup(DAMAGED);
  } finally {
    await reader.cancel().catch(() => {});
  }
}

export async function readBackup(file: Blob, limits = LIMITS): Promise<{ header: Header; rows: Rows; unusable: number }> {
  const rows = Object.fromEntries(TABLES.map((t) => [t, []])) as unknown as Rows;
  let header: Header | null = null;
  let n = 0, ended = false, unusable = 0;
  try {
    for await (const l of unpack(file, limits)) {
      if (ended) throw new BadBackup(DAMAGED);
      const v = JSON.parse(l);
      if (!header) {
        if (v?.app !== "openchalk" || v.kind !== "backup") throw new BadBackup("This is not an OpenChalk backup.");
        if (v.format > FORMAT || v.schema > SCHEMA_VERSION) throw new BadBackup("This backup is from a newer version of OpenChalk. Update this one, then try again.");
        header = Header.parse(v);
      } else if (Array.isArray(v)) {
        if (++n > limits.rows || !Object.hasOwn(ROWS, v[0])) throw new BadBackup(DAMAGED);
        let row = v[1];
        for (let s = header.schema; s < SCHEMA_VERSION; s++) row = UPGRADE[s - 1](v[0], row);
        const ok = ROWS[v[0] as Table].safeParse(row);
        if (!ok.success) throw new BadBackup(DAMAGED);
        if (v[0] === "artifacts" && !usableArtifact(row.kind, row.json)) unusable++;
        else rows[v[0] as Table].push(ok.data as never);
      } else {
        ended = v?.end === true && v.rows === n;
        if (!ended) throw new BadBackup(DAMAGED);
      }
    }
  } catch (e) {
    if (e instanceof BadBackup) throw e;
    throw new BadBackup(header ? DAMAGED : "This is not an OpenChalk backup.");
  }
  if (!header || !ended) throw new BadBackup(DAMAGED);
  return { header, rows, unusable };
}
