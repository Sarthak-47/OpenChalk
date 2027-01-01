import type { Case, Spec } from "./problems/types";

/** Test data as a student would write it in Python. */
export function python(v: unknown): string {
  if (v === null || v === undefined) return "None";
  if (v === true) return "True";
  if (v === false) return "False";
  if (typeof v === "string") return JSON.stringify(v);
  if (typeof v !== "object") return String(v);
  if (Array.isArray(v)) return `[${v.map(python).join(", ")}]`;
  const o = v as Record<string, unknown>;
  if (Object.keys(o).length === 1) {
    if (Array.isArray(o.list)) return o.list.length ? `${o.list.map(python).join(" → ")} → None` : "None";
    if (Array.isArray(o.cycle)) {
      const [items, back] = o.cycle as [unknown[], number];
      return items.length ? `${items.map(python).join(" → ")} → ${back >= 0 ? `back to ${python(items[back])}` : "None"}` : "None";
    }
    if (Array.isArray(o.tree)) return o.tree.length ? `tree ${python(o.tree)}` : "None";
  }
  return `{${Object.entries(o).map(([k, x]) => `${python(k)}: ${python(x)}`).join(", ")}}`;
}

export function callText(spec: Spec, t: Case): string {
  const args = t.args.map(python).join(", ");
  if (!spec.cls) return `${spec.fn}(${args})`;
  return [`${spec.cls}(${args})`, ...(t.ops ?? []).map(([op, ...a]) => `${op}(${a.map(python).join(", ")})`)].join(", ");
}

/** A name for a program of one's own: its first comment, or the first thing it defines. */
export function titleOf(code: string): string {
  const note = /^\s*(?:#+|--+)\s*(\S.*)$/m.exec(code.split("\n").slice(0, 3).join("\n"))?.[1];
  const name = /^\s*(?:def|class|create\s+table(?:\s+if\s+not\s+exists)?)\s+(\w+)/im.exec(code)?.[1];
  return (note ?? name ?? code.split("\n").find((l) => l.trim())?.trim() ?? "Untitled").slice(0, 60);
}

/** Could this be Python? Used for code that a tutor wrote without saying. */
export function looksLikePython(code: string, lang = ""): boolean {
  if (/^(py|python|python3)$/i.test(lang)) return true;
  if (lang && !/^(text|code|txt)$/i.test(lang)) return false;
  const lines = code.split("\n").filter((l) => l.trim());
  if (lines.length < 2 || /[{};]\s*$|^\s*(#include|SELECT|function|public|int |void |const |let |var )/m.test(code)) return false;
  return /^\s*(def \w+\(.*\).*:|class \w+.*:|for .+ in .+:|while .+:|if .+:|from \w+ import|import \w+|print\()/m.test(code);
}
