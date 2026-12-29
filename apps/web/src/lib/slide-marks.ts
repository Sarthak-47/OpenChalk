/** Find words on a slide, so the pen can circle them. Places are in a box 1000 wide. */

export interface TextBox {
  text: string;
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Letters and digits only. NFKD first: the italic letters of a formula have no lower case of their own. */
const plain = (c: string) => c.normalize("NFKD").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

/** One box per line that the words are on. Empty when they are not on the page as written. */
export function findWords(quote: string, boxes: TextBox[]): Rect[] {
  let all = "";
  const from: { box: number; at: number; to: number }[] = [];
  boxes.forEach((b, box) => {
    const chars = [...b.text];
    chars.forEach((c, i) => {
      for (const p of plain(c)) {
        all += p;
        from.push({ box, at: i / chars.length, to: (i + 1) / chars.length });
      }
    });
  });
  // A small model misquotes the end more often than the start.
  const words = quote.split(/\s+/).map((w) => [...w].map(plain).join("")).filter(Boolean);
  let start = -1;
  let length = 0;
  for (let n = words.length; n >= Math.max(1, Math.ceil(words.length * 0.6)); n--) {
    const want = words.slice(0, n).join("");
    if (want.length < 2) break;
    start = all.indexOf(want);
    length = want.length;
    if (start >= 0) break;
  }
  // Or it put words around the ones on the page: the longest run that is there, if it is most of the quote.
  if (start < 0) {
    const size = words.join("").length;
    for (let i = 1; i < words.length; i++)
      for (let j = words.length; j > i; j--) {
        const want = words.slice(i, j).join("");
        if (want.length < Math.max(4, size * 0.5) || (start >= 0 && want.length <= length)) break;
        const at = all.indexOf(want);
        if (at < 0) continue;
        start = at;
        length = want.length;
        break;
      }
  }
  if (start < 0) return [];
  const lines: Rect[] = [];
  for (let i = start; i < start + length; ) {
    const { box, at } = from[i];
    let end = i;
    while (end + 1 < start + length && from[end + 1].box === box) end++;
    const b = boxes[box];
    const r = { x: b.x + b.w * at, y: b.y, w: b.w * (from[end].to - at), h: b.h };
    const line = lines.at(-1);
    if (line && Math.abs(line.y + line.h / 2 - r.y - r.h / 2) < Math.max(line.h, r.h) * 0.6) {
      const x = Math.min(line.x, r.x);
      const y = Math.min(line.y, r.y);
      Object.assign(line, { w: Math.max(line.x + line.w, r.x + r.w) - x, h: Math.max(line.y + line.h, r.y + r.h) - y, x, y });
    } else lines.push(r);
    i = end + 1;
  }
  return lines;
}

const NOTE = 34;

/** Where a short note fits beside marked words without covering others. Null when there is no room for it. */
export function placeNote(r: Rect, note: string, words: Rect[], height: number): { x: number; y: number } | null {
  const w = note.length * 15 + 8;
  const right = Math.max(r.x + r.w, ...words.filter((b) => b.y < r.y + r.h && b.y + b.h > r.y).map((b) => b.x + b.w));
  const left = Math.min(Math.max(8, r.x), 992 - w);
  const tries = [
    { x: right + 34, y: r.y + r.h / 2 - NOTE / 2 },
    { x: left, y: r.y + r.h + 18 },
    { x: left, y: r.y - NOTE - 18 },
    { x: 992 - w, y: r.y + r.h / 2 - NOTE / 2 },
  ];
  const free = tries.find(
    (t) => t.x + w <= 996 && t.y >= 4 && t.y + NOTE <= height - 4 && !words.some((b) => b.x < t.x + w && b.x + b.w > t.x && b.y < t.y + NOTE && b.y + b.h > t.y),
  );
  // The words stand on the line at the bottom of their box.
  return free ? { x: free.x, y: free.y + NOTE - 8 } : null;
}

/** Drawn by hand: a loop that does not quite close, or a line under the words. */
export function penPath(r: Rect, mark: "circle" | "underline"): string {
  const n = (v: number) => v.toFixed(1);
  if (mark === "underline") {
    const y = r.y + r.h + 5;
    return `M${n(r.x - 3)} ${n(y + 2)}C${n(r.x + r.w * 0.3)} ${n(y - 3)} ${n(r.x + r.w * 0.6)} ${n(y + 5)} ${n(r.x + r.w + 4)} ${n(y)}`;
  }
  const cx = r.x + r.w / 2;
  const cy = r.y + r.h / 2;
  const a = r.w / 2 + 18;
  const b = r.h / 2 + 13;
  const k = 0.55;
  return `M${n(cx - a * 0.5)} ${n(cy - b * 0.95)}C${n(cx + a * 0.4)} ${n(cy - b * 1.2)} ${n(cx + a)} ${n(cy - b * k)} ${n(cx + a)} ${n(cy)}C${n(cx + a)} ${n(cy + b * k)} ${n(cx + a * k)} ${n(cy + b)} ${n(cx)} ${n(cy + b)}C${n(cx - a * k)} ${n(cy + b)} ${n(cx - a)} ${n(cy + b * k)} ${n(cx - a)} ${n(cy)}C${n(cx - a)} ${n(cy - b * 0.7)} ${n(cx - a * 0.6)} ${n(cy - b)} ${n(cx - a * 0.1)} ${n(cy - b * 1.02)}`;
}
