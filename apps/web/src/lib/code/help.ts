import type { ChatMessage } from "../llm/providers";
import type { Problem } from "./problems/types";
import { rowsText, tablesOf } from "./sql";

/** What the tutor is told about a program. The facts come from running it, so it never has to guess what the code does. */

export type Kind = "wrong" | "step" | "explain" | "ask";

const numbered = (code: string) => code.split("\n").map((l, i) => `${String(i + 1).padStart(3)} ${l}`).join("\n");

const TASK: Record<Kind, string> = {
  wrong: `The code fails the test below. Answer in exactly this form, at most 75 words in all:

**What happens:** what the code does on this input and where that parts from what is wanted, with the actual numbers from the facts.

**Look at:** the line number, and the value to watch there.

**Ask yourself:** one question about what should be true at that line.

Never say what to change, and never write "must", "should be changed" or corrected code: finding the fix is the student's work.`,
  step: `The student is watching the code run and stopped at the last step in the facts. In at most 70 words, say why this line is there and why it does what it does at this moment. Use the actual numbers. Do not describe the whole program.`,
  explain: `Explain this program to the student. One sentence on what it does, then a short list: each important part, with its line numbers and why it is needed. End with its running time in big-O and the reason in one sentence. At most 170 words.`,
  ask: `Answer the student's question about this program. Be short and concrete, and use line numbers.`,
};

const SQL_EXPLAIN = `Explain this query to the student in the order a database works it out: FROM and the joins, WHERE, GROUP BY, HAVING, SELECT, ORDER BY. One short sentence for each part that is there, with its line number. End with what one row of the result stands for. At most 150 words.`;

export function helpMessages(o: { kind: Kind; code: string; facts?: string; question?: string; problem?: Problem; sql?: boolean }): ChatMessage[] {
  const { kind, code, facts, question, problem, sql } = o;
  const system = [
    `You help an engineering student with ${sql ? "SQL, in SQLite" : "Python"}. Speak to them as \"you\", in plain words, without praise or filler. Use Markdown, with \`code\` for names.`,
    "The facts come from really running the program. They are right, even where you would expect something else. Never claim that the code does anything they contradict.",
    problem && `The task:\n${problem.ask}`,
    problem?.sql && `The tables:\n${tablesOf(problem.sql, 0).map((t) => `${t.name}\n${rowsText(t.cols, t.rows, 5)}`).join("\n\n")}`,
    sql && kind === "explain" ? SQL_EXPLAIN : TASK[kind],
    kind === "ask" && (problem
      ? "This is practice. Never write the whole answer, even when they ask for it: show at most 3 lines of code, and say what the next step is. If they want the whole answer, tell them that the button “Show an answer” appears under the third hint."
      : "Show code when it helps, and only the lines that matter."),
  ].filter(Boolean).join("\n\n");
  const user = [
    `The program:\n${numbered(code)}`,
    facts && `Facts from running it:\n${facts}`,
    question && `The question: ${question}`,
  ].filter(Boolean).join("\n\n");
  return [{ role: "system", content: system }, { role: "user", content: user }];
}
