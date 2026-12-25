/** How an algorithm's running time grows: rules to apply, not sums to calculate. */

/** Is a bound asked for? The calculator can confirm each number on the way and still not the conclusion. */
export function asksGrowth(problem: string): boolean {
  return /\bT\s*\(\s*n\s*\)\s*=|\bmaster(?:'s)? theorem\b|\b(?:time|space|asymptotic|worst[- ]case|average[- ]case) complexity\b|\bbig[- ](?:o|theta|omega)\b|\b(?:asymptotically )?tight bound\b/i.test(problem);
}

/** An algorithm to carry out by hand, a schedule or a query: trying the calculator first only costs a minute. */
export function isTrace(problem: string): boolean {
  return /\b(?:knapsack|dynamic programming|longest common (?:sub)?sequence|dijkstra|bellman[- ]ford|floyd[- ]warshall|kruskal|prim'?s algorithm|(?:breadth|depth)[- ]first|topological (?:sort|order)|huffman|(?:quick|merge|heap|bubble|insertion|selection) ?sort|round robin|shortest (?:job|remaining time)(?: first)?|first come first served|page replacement|banker'?s algorithm|sql|subnets?|truth table|karnaugh|k-map|pseudocode|red[- ]black|avl|b\+?[- ]tree|normal form|turing machine|finite automat\w+|regular expression)\b/i.test(problem);
}

const plain = (t: string) =>
  t
    .replace(/\\(?:left|right|,|;|!)|\$/g, "")
    .replace(/\\frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g, "$1/$2")
    .replace(/\\(?:Theta|Omega|log|lg|ln|sqrt)/g, (m) => m.slice(1))
    .replace(/\\cdot|\\times|[·×*]/g, " ")
    .replace(/²/g, "^2")
    .replace(/³/g, "^3")
    .replace(/[{}]/g, "");

/** n^k (log n)^p, from "3 n^2 log n", "cn", "Theta(n)" or "1". */
function power(text: string): { k: number; p: number } | null {
  let t = text.trim().replace(/^(?:Θ|Theta|O)\s*\((.*)\)$/i, "$1").replace(/^(?:\d+(?:\.\d+)?|c)\s*(?=n|log|lg|sqrt|\()/i, "").trim();
  let [k, p] = [0, 0];
  t = t.replace(/\(?\s*(?:log|lg|ln)(?:_?2)?(?:\s*\^\s*(\d+))?\s*\(?\s*n\s*\)?\s*\)?/i, (_, e) => ((p = Number(e ?? 1)), ""));
  t = t.replace(/(?:sqrt\s*\(?\s*n\s*\)?|√n)/i, () => ((k += 0.5), ""));
  t = t.replace(/n(?:\s*\^\s*\(?\s*(\d+(?:\.\d+)?(?:\s*\/\s*\d+)?)\s*\)?)?/i, (_, e: string | undefined) => {
    const [a, b = 1] = (e ?? "1").split("/").map(Number);
    k += a / b;
    return "";
  });
  return /^\s*(?:\d+(?:\.\d+)?|c)?\s*$/.test(t) ? { k, p } : null;
}

const show = (k: number, p: number, exponent?: string) => {
  const n = exponent ? `n^{${exponent}}` : k === 0 ? "" : k === 1 ? "n" : k === 0.5 ? "\\sqrt{n}" : `n^{${Number(k.toFixed(4))}}`;
  const log = p === 0 ? "" : p === 1 ? "\\log n" : `\\log^{${p}} n`;
  return `\\Theta(${[n, log].filter(Boolean).join(" ") || "1"})`;
};

/** T(n) = a T(n/b) + f(n) by the Master theorem, or null when it does not have that form. */
export function masterTheorem(problem: string): { bound: string; why: string } | null {
  const m = /T\s*\(\s*n\s*\)\s*=\s*(\d*)\s*T\s*\(\s*n\s*\/\s*(\d+)\s*\)\s*\+\s*((?:[^.,;?]|\.(?=\d))+)/i.exec(plain(problem));
  if (!m) return null;
  const [a, b] = [Number(m[1] || 1), Number(m[2])];
  // The formula ends where the sentence goes on.
  const f = power(m[3].replace(/\s+(?:with|using|by|and|for|where|via|assuming|if|when|to|in)\b[\s\S]*$/i, ""));
  if (!f || a < 1 || b < 2) return null;
  const c = Math.log(a) / Math.log(b);
  const near = Math.abs(c - Math.round(c)) < 1e-9 ? Math.round(c) : c;
  const exponent = Number.isInteger(near * 2) ? undefined : `\\log_{${b}} ${a}`;
  const critical = `n^{\\log_{${b}} ${a}}${exponent ? ` \\approx n^{${c.toFixed(3)}}` : ` = n^{${near}}`}`;
  if (Math.abs(f.k - near) < 1e-9)
    return { bound: show(near, f.p + 1, exponent), why: `f(n) grows like $${critical}$${f.p ? " times a logarithm" : ""}, so one more factor $\\log n$ appears (case 2)` };
  if (f.k < near) return { bound: show(near, 0, exponent), why: `f(n) grows more slowly than $${critical}$, so the leaves of the recursion win (case 1)` };
  return { bound: show(f.k, f.p), why: `f(n) grows faster than $${critical}$ and the regularity condition holds, so f(n) wins (case 3)` };
}
