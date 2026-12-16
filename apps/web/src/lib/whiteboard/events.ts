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

export const Draw = z.discriminatedUnion("shape", [
  DrawBase.extend({ shape: z.literal("box"), label: z.string() }),
  DrawBase.extend({ shape: z.literal("circle"), label: z.string() }),
  DrawBase.extend({ shape: z.literal("text"), text: z.string(), near: z.string().optional() }),
  DrawBase.extend({ shape: z.literal("arrow"), from: z.string(), to: z.string(), label: z.string().optional() }),
  DrawBase.extend({ shape: z.literal("math"), latex: z.string() }),
  DrawBase.extend({ shape: z.literal("plot"), fn: z.string(), domain: z.tuple([z.number(), z.number()]) }),
  // Engineering diagrams, rendered by dedicated components.
  DrawBase.extend({ shape: z.literal("circuit"), netlist: z.string() }),
  DrawBase.extend({ shape: z.literal("free_body"), body: z.string(), forces: z.array(z.object({ label: z.string(), angle_deg: z.number() })) }),
]);

export const Annotate = z.object({
  t: z.literal("annotate"),
  target: z.string(),
  op: z.enum(["highlight", "circle", "underline", "erase"]),
  at: Anchor.optional(),
});

export const AwaitStudent = z.object({
  t: z.literal("await_student"),
  prompt: z.string(),
});

export const BoardEvent = z.union([Say, Draw, Annotate, AwaitStudent]);
export type BoardEvent = z.infer<typeof BoardEvent>;

/** Parse one streamed line. Invalid lines are dropped, never drawn. */
export function parseEventLine(line: string): BoardEvent | null {
  const trimmed = line.trim();
  if (!trimmed) return null;
  try {
    const result = BoardEvent.safeParse(JSON.parse(trimmed));
    return result.success ? result.data : null;
  } catch {
    return null;
  }
}
