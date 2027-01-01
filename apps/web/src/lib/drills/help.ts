import type { ChatMessage } from "../llm/providers";
import { mark, question, shown } from "./check";
import type { Drill, Level } from "./types";

/** What the tutor is told about a numerical. It gets the worked solution, so it never has to calculate. */
export type Kind = "wrong" | "step" | "ask";

const TASK: Record<Kind, string> = {
  wrong: `The student's answer is wrong. In at most 80 words: say what most likely went wrong, using their number and the numbers of the question, and which step to do again. If you cannot tell how they got their number, say so and name the step where this usually goes wrong. Do not give the right answer.`,
  step: `The student is reading the worked solution and stopped at the last step shown. In at most 80 words, say why this step is needed and why it is done this way here. Use the actual numbers. Do not repeat the step and do not go through the others.`,
  ask: `Answer the student's question about this exercise. Be short and concrete.`,
};

export function helpMessages(o: { kind: Kind; drill: Drill; level: Level; number: number; typed?: string[]; step?: number; question?: string }): ChatMessage[] {
  const { kind, drill, level, number, typed, step } = o;
  const made = question(drill, level, number), open = step !== undefined;
  const steps = made.steps.slice(0, kind === "step" && open ? step + 1 : undefined);
  const system = [
    `You help an engineering student with an exercise in ${drill.course}: ${drill.title}. Speak to them as "you", in plain words, without praise or filler. Use Markdown, and LaTeX between $ signs for formulas.`,
    "The worked solution was calculated by a program and is right, even where you would expect something else. Never contradict it and never calculate new numbers that are not in it.",
    TASK[kind],
    !open && "The student has not opened the solution. Never tell them the final answers. Help with the next step only. If they want it all, say that the button “Work it out on the board” shows it.",
  ].filter(Boolean).join("\n\n");
  const answers = made.asks.map((a, i) => {
    const t = typed?.[i]?.trim();
    return `- ${a.label}: ${shown(a)}${t ? `. The student wrote: ${t} (${mark(a, t).state === "right" ? "right" : "wrong"})` : ""}`;
  });
  const user = [
    `The exercise:\n${made.question}`,
    made.figure?.kind === "graph" && `The edges: ${made.figure.edges.map(([a, b, w]) => `${a}–${b} ${w}`).join(", ")}`,
    `The right answers, which only you can see:\n${answers.join("\n")}`,
    `The worked solution:\n${steps.map((s, i) => `${i + 1}. ${s.title}\n${s.explain}`).join("\n\n")}`,
    o.question && `The question: ${o.question}`,
  ].filter(Boolean).join("\n\n");
  return [{ role: "system", content: system }, { role: "user", content: user }];
}
