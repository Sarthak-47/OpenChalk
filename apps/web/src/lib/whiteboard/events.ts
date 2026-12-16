import { z } from "zod";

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

export const CircuitElement = z.object({
  kind: z.enum(["R", "C", "L", "V", "I", "SW", "wire"]),
  label: z.string().default(""),
});

export const Draw = z.discriminatedUnion("shape", [
  DrawBase.extend({ shape: z.literal("box"), label: z.string() }),
  DrawBase.extend({ shape: z.literal("circle"), label: z.string() }),
  DrawBase.extend({ shape: z.literal("text"), text: z.string(), near: z.string().optional() }),
  DrawBase.extend({ shape: z.literal("arrow"), from: z.string(), to: z.string(), label: z.string().optional() }),
  DrawBase.extend({ shape: z.literal("math"), latex: z.string() }),
  DrawBase.extend({ shape: z.literal("plot"), fn: z.string(), domain: z.tuple([z.number(), z.number()]), label: z.string().optional() }),
  // Engineering diagrams, drawn by dedicated renderers.
  DrawBase.extend({
    shape: z.literal("circuit"),
    layout: z.enum(["series", "parallel"]).default("series"),
    elements: z.array(CircuitElement).min(1).max(8),
  }),
  DrawBase.extend({
    shape: z.literal("free_body"),
    body: z.string(),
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
  DrawBase.extend({ shape: z.literal("flow"), nodes: z.array(z.string()).min(2).max(7) }),
]);
export type Draw = z.infer<typeof Draw>;

export const Annotate = z.object({
  t: z.literal("annotate"),
  id: z.string().optional(),
  target: z.string(),
  op: z.enum(["highlight", "circle", "underline", "erase"]),
  at: Anchor.optional(),
});

export type Annotate = z.infer<typeof Annotate>;

export const AwaitStudent = z.object({
  t: z.literal("await_student"),
  prompt: z.string(),
});

export const Clear = z.object({ t: z.literal("clear") });

export const BoardEvent = z.union([Say, Draw, Annotate, AwaitStudent, Clear]);
export type BoardEvent = z.infer<typeof BoardEvent>;

/** Parse one streamed line. Invalid lines are dropped, never drawn. */
export function parseEventLine(line: string): BoardEvent | null {
  const trimmed = line.trim().replace(/^```(?:json)?|```$/g, "").trim().replace(/,$/, "");
  if (!trimmed.startsWith("{")) return null;
  try {
    const result = BoardEvent.safeParse(JSON.parse(trimmed));
    return result.success ? result.data : null;
  } catch {
    return null;
  }
}

/** Split a text stream into complete lines, keeping the unfinished tail. */
export class LineSplitter {
  private buf = "";
  push(chunk: string): string[] {
    this.buf += chunk;
    const lines = this.buf.split("\n");
    this.buf = lines.pop() ?? "";
    return lines;
  }
  flush(): string[] {
    const rest = this.buf;
    this.buf = "";
    return rest.trim() ? [rest] : [];
  }
}
