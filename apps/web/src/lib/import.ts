/**
 * Bring existing flashcards in: Anki text exports, Quizlet exports, CSV and
 * OpenChalk's own JSON. Cards keep their wording; maths delimiters are
 * converted to the $...$ form OpenChalk renders.
 */

export interface ImportedCard {
  front: string;
  back: string;
  tag?: string;
}

/** Anki and HTML exports: \( \) and \[ \] maths, <br>, entities. */
export function cleanField(s: string): string {
  return s
    .replace(/\\\(([\s\S]*?)\\\)/g, (_, m) => `$${m.trim()}$`)
    .replace(/\\\[([\s\S]*?)\\\]/g, (_, m) => `$$${m.trim()}$$`)
    .replace(/\[\$\$?\]([\s\S]*?)\[\/\$\$?\]/g, (_, m) => `$${m.trim()}$`)
    .replace(/<br\s*\/?>|<\/div>|<\/p>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/[ \t]+\n/g, "\n")
    .trim();
}

/** Split one CSV/TSV line set into rows, honouring quotes and newlines inside them. */
export function parseDelimited(text: string, sep: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"' && cell === "") quoted = true;
    else if (ch === sep) {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || (ch === "\r" && text[i + 1] === "\n")) {
      if (ch === "\r") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += ch;
  }
  if (cell || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim()));
}

function fromJson(text: string): ImportedCard[] | null {
  try {
    const data = JSON.parse(text) as unknown;
    const list = Array.isArray(data) ? data : (data as { cards?: unknown[] })?.cards;
    if (!Array.isArray(list)) return null;
    return list
      .map((c) => {
        const o = c as Record<string, unknown>;
        const steps = Array.isArray(o.steps) ? (o.steps as string[]).map((s, i) => `${i + 1}. ${s}`).join("\n") : "";
        return { front: String(o.front ?? o.term ?? o.question ?? ""), back: String(o.back ?? o.definition ?? o.answer ?? steps), tag: o.tag ? String(o.tag) : undefined };
      })
      .filter((c) => c.front.trim() && c.back.trim());
  } catch {
    return null;
  }
}

/** Detect the format and return cards (at most 5000). */
export function parseCards(text: string, filename = ""): { cards: ImportedCard[]; format: string } {
  const body = text.replace(/^﻿/, "");
  if (/\.json$/i.test(filename) || /^\s*[[{]/.test(body)) {
    const cards = fromJson(body);
    if (cards) return { cards: cards.slice(0, 5000), format: "JSON" };
  }

  // Anki "Notes in Plain Text": #key:value header lines.
  const header: Record<string, string> = {};
  const lines = body.split(/\r?\n/);
  while (lines.length && lines[0].startsWith("#")) {
    const m = /^#([\w ]+):(.*)$/.exec(lines.shift()!);
    if (m) header[m[1].trim().toLowerCase()] = m[2].trim();
  }
  const rest = lines.join("\n");
  const sepName = header.separator?.toLowerCase();
  let sep = sepName === "tab" ? "\t" : sepName === "comma" ? "," : sepName === "semicolon" ? ";" : sepName === "pipe" ? "|" : "";
  let format = Object.keys(header).length ? "Anki" : "";
  if (!sep) {
    const first = rest.split("\n").slice(0, 20).join("\n");
    sep = first.includes("\t") ? "\t" : first.includes(";") && !first.includes(",") ? ";" : ",";
    if (!format) format = sep === "\t" ? "Quizlet/TSV" : "CSV";
  }

  let rows = parseDelimited(rest, sep);
  // Quizlet's "term - definition" export uses one line per card.
  if (rows.every((r) => r.length < 2) && /\s[-–]\s/.test(rest)) {
    rows = rest.split(/\r?\n/).filter((l) => l.trim()).map((l) => l.split(/\s[-–]\s/, 2));
    format = "Quizlet";
  }
  const tagCol = header["tags column"] ? Number(header["tags column"]) - 1 : -1;
  if (rows.length && /^(front|term|question)$/i.test(rows[0][0]?.trim() ?? "") && /^(back|definition|answer)$/i.test(rows[0][1]?.trim() ?? "")) rows = rows.slice(1);

  const cards = rows
    .filter((r) => r.length >= 2)
    .map((r) => {
      const tag = tagCol >= 0 ? r[tagCol] : r.length >= 3 && format === "CSV" ? r[2] : undefined;
      return { front: cleanField(r[0]), back: cleanField(r[1]), tag: tag?.trim() || undefined };
    })
    .filter((c) => c.front && c.back);
  return { cards: cards.slice(0, 5000), format: format || "CSV" };
}
