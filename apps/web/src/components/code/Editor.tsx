"use client";

import { useEffect, useMemo, useRef, type KeyboardEvent } from "react";

/** A small editor for Python and SQL: a real text box, with the colours drawn behind it. */

const TOKEN = /(#.*)|((?:\b[rbfRBF]{1,2})?(?:"""[\s\S]*?(?:"""|$)|'''[\s\S]*?(?:'''|$)|"(?:\\.|[^"\\\n])*"?|'(?:\\.|[^'\\\n])*'?))|\b(\d[\d_]*(?:\.\d+)?(?:e[+-]?\d+)?|0x[\da-f]+)\b|\b(False|None|True|and|as|assert|async|await|break|class|continue|def|del|elif|else|except|finally|for|from|global|if|import|in|is|lambda|nonlocal|not|or|pass|raise|return|try|while|with|yield)\b|(?<=\b(?:def|class)\s+)(\w+)/gi;
const SQL = /(--.*|\/\*[\s\S]*?(?:\*\/|$))|('(?:[^']|'')*'?|"[^"\n]*"?)|\b(\d+(?:\.\d+)?)\b|\b(all|alter|and|as|asc|begin|between|by|case|check|create|cross|default|delete|desc|distinct|drop|else|end|except|exists|explain|filter|following|foreign|from|full|group|having|in|index|inner|insert|intersect|into|is|join|key|left|like|limit|natural|not|null|offset|on|or|order|outer|over|partition|preceding|primary|range|recursive|references|returning|right|rows|select|set|table|then|unbounded|union|unique|update|using|values|view|when|where|window|with)\b|\b(avg|cast|coalesce|count|date|dense_rank|first_value|group_concat|ifnull|integer|julianday|lag|last_value|lead|length|lower|max|min|ntile|nullif|rank|real|round|row_number|strftime|substr|sum|text|total|trim|upper)\b/gi;
const KINDS = ["rem", "str", "num", "key", "def"];
export type Lang = "python" | "sql";

/** Lines of coloured pieces. */
export function coloured(code: string, lang: Lang = "python"): [string, string][][] {
  const lines: [string, string][][] = [[]];
  const put = (kind: string, text: string) =>
    text.split("\n").forEach((part, i) => {
      if (i) lines.push([]);
      if (part) lines.at(-1)!.push([kind, part]);
    });
  let last = 0;
  for (const m of code.matchAll(lang === "sql" ? SQL : TOKEN)) {
    put("", code.slice(last, m.index));
    put(KINDS[m.slice(1).findIndex((g) => g !== undefined)], m[0]);
    last = m.index + m[0].length;
  }
  put("", code.slice(last));
  return lines;
}

const insert = (text: string) => document.execCommand("insertText", false, text);

/** What Tab, Enter and Backspace do in code. True when the key is dealt with. */
function edit(e: KeyboardEvent<HTMLTextAreaElement>, lang: Lang): boolean {
  const el = e.currentTarget;
  const { value, selectionStart: a, selectionEnd: b } = el;
  const start = value.lastIndexOf("\n", a - 1) + 1;
  const whole = (change: (line: string) => string) => {
    const end = value.indexOf("\n", Math.max(a, b - 1)) < 0 ? value.length : value.indexOf("\n", Math.max(a, b - 1));
    const before = value.slice(start, end), after = before.split("\n").map(change).join("\n");
    if (after === before) return;
    el.setSelectionRange(start, end);
    insert(after);
    const first = after.split("\n")[0].length - before.split("\n")[0].length;
    if (a === b) el.setSelectionRange(Math.max(start, a + first), Math.max(start, a + first));
    else el.setSelectionRange(start, start + after.length);
  };
  if (e.key === "Tab") {
    if (e.shiftKey) whole((l) => l.replace(/^ {1,4}/, ""));
    else if (value.slice(a, b).includes("\n")) whole((l) => (l ? `    ${l}` : l));
    else insert(" ".repeat(4 - ((a - start) % 4)));
    return true;
  }
  if (e.key === "/" && (e.ctrlKey || e.metaKey)) {
    const on = value.slice(start, b).split("\n").every((l) => !l.trim() || /^\s*(#|--)/.test(l));
    whole((l) => (on ? l.replace(/^(\s*)(?:#|--) ?/, "$1") : l.trim() ? l.replace(/^(\s*)/, lang === "sql" ? "$1-- " : "$1# ") : l));
    return true;
  }
  if (e.key === "Enter" && !e.ctrlKey && !e.metaKey && !e.nativeEvent.isComposing) {
    const line = value.slice(start, a);
    const indent = /^ */.exec(line)![0];
    const code = lang === "sql" ? "" : line.replace(/#.*$/, "").trimEnd();
    insert(`\n${code.endsWith(":") ? `${indent}    ` : /^\s*(return|break|continue|pass|raise)\b/.test(code) ? indent.slice(4) : indent}`);
    return true;
  }
  if (e.key === "Backspace" && a === b && a > start && /^ +$/.test(value.slice(start, a))) {
    el.setSelectionRange(a - (((a - start - 1) % 4) + 1), a);
    document.execCommand("delete");
    return true;
  }
  return false;
}

export function Editor({ code, lang = "python", onChange, onRun, line, to, bad, label, readOnly }: { code: string; lang?: Lang; onChange: (code: string) => void; onRun: () => void; /** The line that is running now. */ line?: number | null; /** The last of the lines, when there are several. */ to?: number | null; /** The line with a mistake. */ bad?: number | null; label: string; readOnly?: boolean }) {
  const lines = useMemo(() => coloured(code, lang), [code, lang]);
  const box = useRef<HTMLDivElement>(null);
  const leave = useRef(false);
  useEffect(() => {
    const el = box.current, row = el?.querySelector<HTMLElement>(".now, .bad");
    if (!el || !row) return;
    if (row.offsetTop < el.scrollTop + 30 || row.offsetTop > el.scrollTop + el.clientHeight - 60) el.scrollTo({ top: row.offsetTop - el.clientHeight / 2, behavior: "smooth" });
  }, [line, bad]);
  return (
    <div className="editor" ref={box}>
      <div className="editor-page">
        <pre aria-hidden="true">
          {lines.map((l, i) => (
            <div key={i} className={`ln${line && i + 1 >= line && i + 1 <= (to ?? line) ? " now" : ""}${bad === i + 1 ? " bad" : ""}`}>
              {l.map(([k, t], j) => (k ? <span key={j} className={`t-${k}`}>{t}</span> : t))}
              {"\n"}
            </div>
          ))}
        </pre>
        <textarea
          aria-label={`${label}. Tab indents. Press Escape, then Tab, to move on.`}
          value={code}
          readOnly={readOnly}
          spellCheck={false}
          autoCapitalize="off"
          autoComplete="off"
          autoCorrect="off"
          wrap="off"
          onChange={(e) => onChange(e.target.value.replace(/\t/g, "    "))}
          onKeyDown={(e) => {
            if (e.key === "Escape") leave.current = true;
            else if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
              e.preventDefault();
              onRun();
            } else if (readOnly) return;
            else if (!(e.key === "Tab" && leave.current) && edit(e, lang)) e.preventDefault();
            if (!["Escape", "Shift", "Tab"].includes(e.key)) leave.current = false;
          }}
          onBlur={() => (leave.current = false)}
        />
      </div>
    </div>
  );
}
