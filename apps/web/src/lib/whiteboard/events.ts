import { z } from "zod";
import { repairLatexJson } from "../llm/json";

/**
 * The live tutor's output stream: one JSON object per line.
 * "say" lines go to text-to-speech; "draw" lines wait in a queue and fire
 * when the voice reaches their anchor word, so the pen moves as it speaks.
 */

const Anchor = z.object({ say: z.string(), word: z.string() });

export const Region = z.enum(["top", "left", "center", "right", "bottom"]);

export const Say = z.object({
  t: z.literal("say"),
  id: z.string(),
  text: z.string().min(1),
});

const DrawBase = z.object({
  t: z.literal("draw"),
  id: z.string(),
  at: Anchor.optional(),
  region: Region.optional(),
  dur_ms: z.number().int().positive().max(10_000).optional(),
});

/*
 * "calc" on written maths is calculator input that must give the number shown.
 * The server runs it and corrects the line before the student sees it.
 */

/** Models write numbers and strings interchangeably. */
const Cell = z.union([z.string(), z.number()]).transform(String);

export const CircuitElement = z.object({
  kind: z.enum(["R", "C", "L", "V", "I", "SW", "wire"]),
  // Drawings carry plain text, not LaTeX.
  label: z.string().default("").transform((s) => s.replace(/\\Omega\b/g, "Ω").replace(/\\mu\b\s*/g, "µ").replace(/\\(?:text|mathrm)\{([^{}]*)\}/g, "$1").replace(/\\[,;! ]|\$/g, " ").trim()),
  /** From the top wire to the bottom one, for circuits that are partly parallel. */
  across: z.boolean().optional().catch(undefined),
});

export const Draw = z.discriminatedUnion("shape", [
  DrawBase.extend({ shape: z.literal("box"), label: z.string() }),
  DrawBase.extend({ shape: z.literal("circle"), label: z.string() }),
  DrawBase.extend({ shape: z.literal("text"), text: z.string(), near: z.string().optional() }),
  DrawBase.extend({ shape: z.literal("arrow"), from: z.string(), to: z.string(), label: z.string().optional() }),
  DrawBase.extend({ shape: z.literal("math"), latex: z.string(), calc: z.string().optional() }),
  // A lecturer's board: a title, what is given, numbered steps, a boxed answer.
  DrawBase.extend({ shape: z.literal("heading"), text: z.string().min(1) }),
  DrawBase.extend({ shape: z.literal("list"), title: z.string().optional(), items: z.array(Cell).min(1).max(8) }),
  DrawBase.extend({ shape: z.literal("step"), n: z.coerce.number().int().optional(), text: z.string().default(""), latex: z.string().optional(), calc: z.string().optional() }),
  DrawBase.extend({ shape: z.literal("answer"), latex: z.string().min(1), calc: z.string().optional() }),
  DrawBase.extend({
    shape: z.literal("plot"),
    fn: z.string().optional(),
    fns: z.array(z.object({ fn: z.string(), label: z.string().optional() })).max(4).optional(),
    domain: z.tuple([z.coerce.number(), z.coerce.number()]).default([-5, 5]),
    label: z.string().optional(),
    /** Points marked on the curve, for example the steps of gradient descent. */
    points: z.array(z.object({ x: z.coerce.number(), y: z.coerce.number().optional(), label: z.string().optional() })).max(12).optional(),
    /** Raw data for a scatter plot: [x, y] or [x, y, class]. */
    data: z.array(z.array(z.coerce.number()).min(2).max(3)).max(60).optional(),
    tangent_at: z.coerce.number().optional(),
    /** Shade under the curve between two x values. */
    shade: z.tuple([z.coerce.number(), z.coerce.number()]).optional(),
  }),
  // Machine learning, statistics and linear algebra.
  DrawBase.extend({
    shape: z.literal("matrix"),
    calc: z.string().optional(),
    name: z.string().optional(),
    rows: z.array(z.array(Cell).min(1).max(7)).min(1).max(6),
    highlight: z.object({ row: z.number().int().optional(), col: z.number().int().optional() }).optional(),
  }),
  DrawBase.extend({ shape: z.literal("table"), headers: z.array(Cell).min(1).max(6), rows: z.array(z.array(Cell).max(6)).max(8) }),
  DrawBase.extend({ shape: z.literal("network"), layers: z.array(z.coerce.number().int().min(1).max(50)).min(2).max(6), labels: z.array(z.string()).optional() }),
  DrawBase.extend({ shape: z.literal("bars"), labels: z.array(Cell).min(1).max(10), values: z.array(z.coerce.number()).min(1).max(10), label: z.string().optional() }),
  DrawBase.extend({
    shape: z.literal("tree"),
    root: z.string(),
    branches: z
      .array(z.object({ p: Cell.optional(), label: z.string(), children: z.array(z.object({ p: Cell.optional(), label: z.string() })).max(3).optional() }))
      .min(1)
      .max(4),
  }),
  DrawBase.extend({ shape: z.literal("vectors"), vectors: z.array(z.object({ x: z.coerce.number(), y: z.coerce.number(), label: z.string().optional() })).min(1).max(5) }),
  // Engineering diagrams, drawn by dedicated renderers.
  DrawBase.extend({
    shape: z.literal("circuit"),
    layout: z.enum(["series", "parallel"]).catch("series"), // a model may copy "series|parallel" as it stands
    elements: z.array(CircuitElement).min(1).max(8),
  }),
  DrawBase.extend({
    shape: z.literal("free_body"),
    body: z.string(),
    /** The body stands on a slope of this many degrees. */
    slope_deg: z.coerce.number().min(-80).max(80).optional().catch(undefined),
    forces: z.array(z.object({ label: z.string(), angle_deg: z.number() })).min(1).max(8),
  }),
  DrawBase.extend({
    shape: z.literal("beam"),
    span: z.string().optional(),
    supports: z.array(z.object({ type: z.enum(["pin", "roller", "fixed"]), at: z.number().min(0).max(1) })).max(3),
    loads: z
      .array(
        z.object({
          type: z.enum(["point", "udl", "moment"]),
          at: z.number().min(0).max(1),
          to: z.number().min(0).max(1).optional(),
          label: z.string(),
        }),
      )
      .max(6),
  }),
  // Computer science: code, and things joined by named arrows (threads and locks, servers, states, tree nodes).
  DrawBase.extend({ shape: z.literal("code"), code: z.union([z.string().min(1), z.array(z.string()).min(1).transform((l) => l.join("\n"))]).transform((c) => c.replace(/\t/g, "  ").trimEnd()) }),
  DrawBase.extend({
    shape: z.literal("graph"),
    nodes: z.array(Cell).max(10).default([]),
    edges: z.array(z.object({ from: Cell, to: Cell, label: Cell.optional() })).min(1).max(14),
    directed: z.boolean().default(true).catch(true),
  }),
  DrawBase.extend({ shape: z.literal("flow"), nodes: z.array(z.string()).min(2).max(7) }),
]);
export type Draw = z.infer<typeof Draw>;

export const Annotate = z.object({
  t: z.literal("annotate"),
  id: z.string().optional(),
  target: z.string(),
  op: z.enum(["highlight", "circle", "underline", "box", "erase"]),
  at: Anchor.optional(),
});

export type Annotate = z.infer<typeof Annotate>;

export const AwaitStudent = z.object({
  t: z.literal("await_student"),
  prompt: z.string(),
  /** The expected answer. Kept on the server, never sent to the browser. */
  answer: Cell.optional(),
});

/** The outline of a lesson. Kept on the server to steer the next turns. */
export const Plan = z.object({ t: z.literal("plan"), goal: z.string(), steps: z.array(z.string()).min(1).max(8) });

export const Clear = z.object({ t: z.literal("clear") });

export const BoardEvent = z.union([Say, Draw, Annotate, AwaitStudent, Plan, Clear]);
export type BoardEvent = z.infer<typeof BoardEvent>;

/**
 * Beams are placed from 0 to 1, but a model that has just said "2 m from the
 * left" writes 2. Give it back as a share of the length.
 */
function beamInShares(raw: Record<string, unknown>): Record<string, unknown> {
  const lists = [raw.supports, raw.loads];
  if (raw.shape !== "beam" || !lists.every((l) => Array.isArray(l) && l.every((o) => o && typeof o === "object"))) return raw;
  const [supports, loads] = lists as Record<string, unknown>[][];
  const num = (v: unknown) => (typeof v === "number" ? v : typeof v === "string" ? parseFloat(v) : NaN);
  const places = [...supports, ...loads].flatMap((o) => [num(o.at), num(o.to)]).filter(Number.isFinite);
  const far = Math.max(0, ...places);
  const span = num(raw.span);
  const long = far <= 1 ? 1 : span >= far ? span : far;
  // Supports at 0 and 1 are the two ends, even when the loads are in metres: no beam stands on its first metre.
  const at = supports.map((o) => o.at);
  const ends = long > 1.5 && at.length === 2 && at.includes(0) && at.includes(1);
  const share = (o: Record<string, unknown>) => ({ ...o, at: num(o.at) / long, ...(o.to === undefined || o.to === null ? { to: undefined } : { to: num(o.to) / long }) });
  return { ...raw, span: raw.span === undefined || raw.span === null ? undefined : String(raw.span), supports: ends ? supports : supports.map(share), loads: loads.map(share) };
}

/** Nodes come as names, or as {"id","label"} with the edges naming ids. Edges come as objects or as ["A","B","holds"]. */
function graphByName(raw: Record<string, unknown>): Record<string, unknown> {
  if (raw.shape !== "graph" || !Array.isArray(raw.edges)) return raw;
  const names = new Map<string, string>();
  const nodes = (Array.isArray(raw.nodes) ? raw.nodes : []).map((n: unknown) => {
    if (!n || typeof n !== "object") return n;
    const { id, label, name } = n as Record<string, unknown>;
    const shown = String(label ?? name ?? id ?? "");
    if (id !== undefined) names.set(String(id), shown);
    return shown;
  });
  const edges = raw.edges.map((e: unknown) => {
    const { from, to, label } = (Array.isArray(e) ? { from: e[0], to: e[1], label: e[2] } : (e ?? {})) as Record<string, unknown>;
    return { from: names.get(String(from)) ?? from, to: names.get(String(to)) ?? to, label: label || undefined };
  });
  return { ...raw, nodes, edges };
}

/** Parse one streamed line. Invalid lines are dropped, never drawn. */
export function parseEventLine(line: string): BoardEvent | null {
  const trimmed = line.trim().replace(/^```(?:json)?|```$/g, "").trim().replace(/,$/, "");
  if (!trimmed.startsWith("{")) return null;
  try {
    const raw = graphByName(beamInShares(JSON.parse(repairLatexJson(trimmed)) as Record<string, unknown>));
    const result = BoardEvent.safeParse(raw);
    if (result.success) return result.data;
    // A shape we do not have still had something to say: write it as text.
    const text = raw.latex ?? raw.text ?? raw.label ?? raw.title;
    if (raw.t === "draw" && typeof text === "string" && text) {
      const asText = BoardEvent.safeParse({ t: "draw", id: raw.id, at: raw.at, ...(raw.latex ? { shape: "math", latex: text } : { shape: "text", text }) });
      if (asText.success) return asText.data;
    }
    return null;
  } catch {
    return null;
  }
}

/** Split a text stream into lines, joining JSON objects spread over several. */
export class LineSplitter {
  private buf = "";
  private open = "";
  push(chunk: string): string[] {
    this.buf += chunk;
    const lines = this.buf.split("\n");
    this.buf = lines.pop() ?? "";
    return lines.flatMap((l) => this.join(l));
  }
  private join(line: string): string[] {
    if (!this.open && !line.trim().startsWith("{")) return [line];
    this.open += (this.open ? " " : "") + line.trim();
    // Balanced outside strings, or hopeless: pass it on.
    const bare = this.open.replace(/"(?:[^"\\]|\\.)*"/g, "");
    const depth = bare.split("{").length - bare.split("}").length;
    if (depth > 0 && this.open.length < 4000 && !/^\{\s*"t".*\{\s*"t"/.test(this.open)) return [];
    const done = this.open;
    this.open = "";
    return [done];
  }
  flush(): string[] {
    const rest = [this.open, this.buf].filter((x) => x.trim()).join(" ");
    this.buf = this.open = "";
    return rest ? [rest] : [];
  }
}
