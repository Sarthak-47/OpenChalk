import type { BoardEvent } from "../whiteboard/events";

/**
 * A scripted lesson that shows what the live tutor does, with no model
 * needed: voice, pen and diagrams in sync, ending on a question for you.
 */
export const DEMO: (BoardEvent & { points?: { x: number; y: number | null }[] })[] = [
  { t: "clear" },
  { t: "say", id: "s1", text: "Let's find the current in a simple series circuit." },
  { t: "draw", id: "c1", shape: "circuit", layout: "series", elements: [{ kind: "V", label: "12 V" }, { kind: "R", label: "R1 = 2 kΩ" }, { kind: "R", label: "R2 = 4 kΩ" }], at: { say: "s1", word: "series" } },
  { t: "say", id: "s2", text: "Kirchhoff's voltage law says the voltages around the loop add up to zero." },
  { t: "draw", id: "m1", shape: "math", latex: "\\sum V = 0", region: "right", at: { say: "s2", word: "voltage" } },
  { t: "say", id: "s3", text: "So the source voltage equals the drops across R one and R two." },
  { t: "draw", id: "m2", shape: "math", latex: "12 = I R_1 + I R_2", region: "right", at: { say: "s3", word: "equals" } },
  { t: "annotate", target: "m2", op: "underline", at: { say: "s3", word: "drops" } },
  { t: "say", id: "s4", text: "Factor out the current, and the resistances simply add." },
  { t: "draw", id: "m3", shape: "math", latex: "12 = I\\,(R_1 + R_2)", region: "right", at: { say: "s4", word: "current" } },
  { t: "annotate", target: "m3", op: "highlight", at: { say: "s4", word: "add" } },
  { t: "say", id: "s5", text: "Your turn. What current flows, in milliamps?" },
  { t: "draw", id: "t1", shape: "text", text: "I = ?  (mA)", region: "right", at: { say: "s5", word: "current" } },
  { t: "annotate", target: "t1", op: "circle", at: { say: "s5", word: "milliamps" } },
  { t: "await_student", prompt: "Work out I = 12 V ÷ (2 kΩ + 4 kΩ). Say or type your answer." },
];
