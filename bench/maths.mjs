// Asks the running app to solve the problems in a file and counts what comes out right.
//   node bench/maths.mjs <study set id> [maths.json|engineering.json|mixed.json] [name,name]
// maths.json has matrices, calculus and statistics. engineering.json has circuits, mechanics,
// heat, chemistry and more, with units: there 0.15 MPa and 150 kPa are the same answer. mixed.json has more of both.
// The app and the engine have to be running. An answer counts when every expected value is in it, within 2%.
import { readFileSync } from "node:fs";

const [set, ...rest] = process.argv.slice(2);
const file = rest[0]?.endsWith(".json") ? rest.shift() : "maths.json";
const only = rest[0];
if (!set) {
  console.error("Usage: node bench/maths.mjs <study set id> [maths.json|engineering.json|mixed.json] [name,name]");
  process.exit(1);
}
const problems = JSON.parse(readFileSync(new URL(`./${file}`, import.meta.url), "utf8")).filter((p) => !only || only.split(",").includes(p.name));

/** The numbers in an answer, with \frac{a}{b}, a/b and percentages worked out. */
function numbersIn(text) {
  const t = text
    .replace(/\s*\\times\s*10\^\{?(-?\d+)\}?/g, "e$1")
    .replace(/\\d?frac\{(-?[\d.]+)\}\{([\d.]+)\}/g, (_, a, b) => String(a / b))
    .replace(/(?<![\w.])(-?\d+)\/(\d+)/g, (_, a, b) => String(a / b));
  return [...t.matchAll(/(-?\d+(?:\.\d+)?(?:e-?\d+)?)\s*(\\?%)?/g)].flatMap((m) => (m[2] ? [m[1] / 100, Number(m[1])] : [Number(m[1])]));
}

const near = (n, v) => Math.abs(n - v) <= Math.max(0.02 * Math.abs(v), 0.0051);

let right = 0;
let unanswered = 0;
let verified = 0;
let wrongButVerified = 0;
for (const p of problems) {
  const start = Date.now();
  const res = await fetch(`http://localhost:3000/api/sets/${set}/solve`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ action: "solve", problem: p.question }),
  });
  const body = await res.json();
  if (!res.ok || body.error) {
    // No key, no credit, a busy service: that says nothing about the maths.
    unanswered++;
    console.log(`no answer               ${p.name}: ${body.error ?? res.status}`);
    continue;
  }
  const sol = body.solution ?? body;
  const found = numbersIn(sol.answer ?? "");
  const ok = p.expected.every((v) => found.some((n) => near(n, v) || (p.units && [1, 1e3, 1e-3].some((k) => near(Math.abs(n) * k, Math.abs(v))))));
  right += ok;
  verified += !!sol.verified;
  wrongButVerified += !!sol.verified && !ok;
  console.log(`${ok ? "right" : "WRONG"}  ${sol.verified ? "verified  " : "unverified"}  ${String(Math.round((Date.now() - start) / 1000)).padStart(3)} s  ${p.name}: ${(sol.answer ?? "").slice(0, 100)}`);
}
console.log(`\n${right} of ${problems.length - unanswered} right, ${verified} marked verified, ${wrongButVerified} of those wrong${unanswered ? `. ${unanswered} had no answer because of an error` : ""}`);
