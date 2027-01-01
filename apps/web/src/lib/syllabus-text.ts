/** Reads a university syllabus as it is printed: units with a title, sometimes hours, and topics between commas. */

export interface Unit {
  title: string;
  hours?: number;
  topics: string[];
}

const ROMAN = ["i", "ii", "iii", "iv", "v", "vi", "vii", "viii", "ix", "x", "xi", "xii"];
const HEAD = String.raw`(?:UNIT|Unit|MODULE|Module|CHAPTER|Chapter|SECTION|Section)\s*[-–—:.#]?\s*(?:[IVX]{1,4}|\d{1,2})\b`;
const START = new RegExp(`^\\s*${HEAD}`);
/** A row of a table or a numbered list, where the word "unit" is only in the heading. */
const ROW = /^\|?\s*([IVX]{1,4}|\d{1,2})\s*(?:[|\t.):]|\s{2,})\s*(?=\S)/;
/** Notes to the teacher between the topics. */
const NOISE = /^\s*(?:RBT\b|Bloom|Teaching\s*-?\s*Learning|Pedagogy|CO\s?\d\b|PO\s?\d\b)/i;
/** What follows the topics in a printed syllabus. */
const END = /^\s*(?:text\s*-?\s*books?|reference|recommended|suggested|prescribed|course\s+(?:outcomes?|objectives?)|learning\s+outcomes?|outcomes?\b|evaluation|assessment|web\s+(?:links|resources)|e-?resources|list of experiments|total\b)/i;
const AFTER = String.raw`(?:TEXT\s*-?\s*BOOKS?|Text\s*-?\s*[Bb]ooks?|REFERENCES?|References?|COURSE\s+OUTCOMES?|Course\s+[Oo]utcomes?)\b`;
const HOURS = /[([]?\s*\b(\d{1,3})\s*(?:hrs?|hours?|lectures?|lecs?|periods?|L|H)\b\.?\s*[)\]]?/i;
/** Words that stand alone in a list without naming anything. */
const EMPTY = /^(?:introduction|overview|applications?|operations?|basic concepts|examples?|problems?|numericals?|basics?|review|etc|case stud(?:y|ies)|related problems|simple problems)$/i;
const BULLET = /^\s*(?:[•●▪◦·*‣➢-]|\d{1,2}(?:\.\d{1,2})*[.)]?\s)\s*/;

const clean = (s: string) =>
  s
    .replace(BULLET, "")
    .replace(/^\s*(?:and|&)\s+/i, "")
    .replace(/\s+/g, " ")
    .replace(/^[\s:;,.–—-]+|[\s:;,.–—-]+$/g, "")
    .trim();

/** Commas inside brackets belong to the topic. */
function split(text: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = "";
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === "(" || c === "[") depth++;
    if (c === ")" || c === "]") depth = Math.max(0, depth - 1);
    const sentence = c === "." && /^\s+[A-Z]/.test(text.slice(i + 1, i + 4)) && !/\b(?:vs|etc|e\.g|i\.e|Dr|Mr|No|[A-Z])$/.test(cur);
    const dash = /[–—-]/.test(c) && text[i + 1] === " " && (text[i - 1] === " " || /\p{Lu}/u.test(text[i + 2] ?? ""));
    if (c === "\n" || (depth === 0 && (/[,;•●▪]/.test(c) || sentence || dash))) {
      out.push(cur);
      cur = "";
      if (c === "\n") depth = 0;
    } else cur += c;
  }
  return [...out, cur];
}

function topicsIn(lines: string[]): string[] {
  const most = Math.max(1, lines.length / 2);
  // One topic a line when the lines have bullets or hold no commas. In running text a line ends where the page did.
  const listed = lines.filter((l) => BULLET.test(l)).length >= most || lines.filter((l) => !/[,;]|\s[–—-](?:\s|$)/.test(l)).length >= most;
  const text = lines
    .join(listed ? "\n" : " ")
    .replace(/(\w)-\s+(?=[a-z])/g, "$1")
    .replace(/\b(and|or|of|for|in|to|with|by|using|the)\n/gi, "$1 ");
  const seen = new Set<string>();
  return split(text)
    .map(clean)
    // "Threads: Overview" is about threads.
    .map((t) => { const at = t.indexOf(": "); return at > 0 && EMPTY.test(t.slice(at + 2)) ? t.slice(0, at) : t; })
    .filter((t) => t.length > 1 && t.length <= 160 && /\p{L}/u.test(t) && !EMPTY.test(t) && !seen.has(t.toLowerCase()) && seen.add(t.toLowerCase()))
    .slice(0, 80);
}

export function readSyllabus(text: string): Unit[] {
  // A book's "Chapter 4" in a course made of modules is not a part of the course.
  const word = new RegExp(HEAD).exec(text)?.[0].match(/^\p{L}+/u)?.[0];
  const isUnit = (l: string) => START.test(l) && l.trim().toLowerCase().startsWith(word!.toLowerCase());
  const lines = text
    .replace(/\r/g, "")
    // Text taken out of a PDF often runs the units together.
    .replace(new RegExp(`([.;:)\\]]\\s*|\\s{2,})(?=${HEAD})`, "g"), (all, gap: string, at: number, whole: string) => (whole.slice(at + gap.length).toLowerCase().startsWith(word!.toLowerCase()) ? `${gap}\n` : all))
    .replace(new RegExp(`([.;:)\\]]\\s+)(?=${AFTER})`, "g"), "$1\n")
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l && !(NOISE.test(l) && !HOURS.test(l)))
    .map((l) => (NOISE.test(l) ? HOURS.exec(l)![0] : l));
  const first = word ? lines.findIndex(isUnit) : -1;
  if (first < 0) {
    const rows = lines.filter((l) => ROW.test(l));
    const full = rows.filter((l) => /[:|]/.test(l.replace(ROW, "")) || l.split(/[,;]/).length > 2);
    if (rows.length > 1 && full.length > rows.length / 2) {
      return readSyllabus(lines.map((l) => l.replace(ROW, "Unit $1: ").replace(/\s*\|\s*(\d{1,2})\s*\|?$/, " ($1 hours)").replace(/\s*\|\s*$/, "").replace(/\s*\|\s*/g, ": ")).slice(lines.indexOf(rows[0])).join("\n"));
    }
    const topics = topicsIn(lines.slice(0, Math.max(0, lines.findIndex((l) => END.test(l))) || undefined));
    return topics.length ? [{ title: "Topics", topics }] : [];
  }
  const units: { head: string; body: string[] }[] = [];
  let over = false;
  for (const l of lines.slice(first)) {
    if (isUnit(l)) {
      units.push({ head: l, body: [] });
      over = false;
    } else if (END.test(l)) over = true;
    else if (!over) units.at(-1)!.body.push(l);
  }
  return units
    .map(({ head, body }, i): Unit => {
      const number = /(?:[-–—:.#\s]|^)([IVX]{1,4}|\d{1,2})\b/.exec(head.replace(/^\s*\p{L}+/u, ""))?.[1] ?? String(i + 1);
      const n = /\d/.test(number) ? Number(number) : ROMAN.indexOf(number.toLowerCase()) + 1 || i + 1;
      let rest = head.replace(START, "").replace(/^[\s:.)–—-]+/, "");
      const alone = body.find((l) => l.replace(HOURS, "").trim() === "" && HOURS.test(l));
      const lines = body.filter((l) => l !== alone);
      // The title may stand on the next line.
      if (!rest.replace(HOURS, "").trim() && lines.length && !BULLET.test(lines[0]) && lines[0].length <= 90 && (lines[0].match(/,/g)?.length ?? 0) < 2 && lines.length > 1) rest = `${rest} ${lines.shift()}`;
      // "UNIT I LISTS 9"
      if (lines.length) rest = rest.replace(/(\p{L}{2,}.*?)\s+(\d{1,2})$/u, "$1 ($2 hours)");
      const hours = HOURS.exec(rest);
      const before = hours ? clean(rest.slice(0, hours.index)) : "";
      const after = hours ? rest.slice(hours.index + hours[0].length).replace(/^[\s:.–—-]+/, "") : "";
      // "AC Circuits [9L] Phasors, impedance": the hours stand between the title and the topics.
      const bare = before && after && !before.includes(":") ? `${before}: ${after}` : hours ? rest.replace(hours[0], " ") : rest;
      const colon = /^([^:]{2,90}?)\s*(?::|\s[–—-]\s)\s*(.*)$/.exec(bare.trim());
      let title = "";
      if (colon && colon[1].split(/[,;]/).length < 3) {
        title = colon[1];
        if (colon[2]) lines.unshift(colon[2]);
      } else if (bare.trim().length <= 90 && (bare.match(/[,;]/g)?.length ?? 0) < 2 && lines.length) title = bare;
      else if (bare.trim()) lines.unshift(bare);
      title = clean(title);
      return { title: title ? `Unit ${n}: ${title}` : `Unit ${n}`, ...((hours || alone) && { hours: Number((hours ?? HOURS.exec(alone!)!)[1]) }), topics: topicsIn(lines) };
    })
    .filter((u) => u.topics.length)
    .slice(0, 30);
}

/** The same again as text, one topic a line, for correcting by hand. */
export const writeSyllabus = (units: Unit[]): string =>
  units.map((u) => `${/^Unit \d/.test(u.title) ? u.title : `Unit 1: ${u.title}`}${u.hours ? ` (${u.hours} hours)` : ""}\n${u.topics.map((t) => `• ${t}`).join("\n")}`).join("\n\n");
