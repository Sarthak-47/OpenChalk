import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import http from "node:http";
import https from "node:https";
import path from "node:path";

/**
 * 3210: the built site, as a plain host serves it: files, and 404.html for the rest.
 * 3212: a stand-in for the OpenAI-style services. 3213: one for Anthropic.
 */
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".wasm": "application/wasm", ".svg": "image/svg+xml", ".woff2": "font/woff2" };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const cors = (q) => ({ "access-control-allow-origin": q.headers.origin ?? "*", "access-control-allow-headers": q.headers["access-control-request-headers"] ?? "*", "access-control-allow-methods": "*" });
async function bodyOf(q) {
  let s = "";
  for await (const c of q) s += c;
  return JSON.parse(s || "{}");
}

const WORDS = Array.from({ length: 40 }, (_, i) => `word${i} `);
const NOTES = JSON.stringify({ sections: [{ heading: "Ohm's law", points: [{ text: "Current is proportional to voltage: $V = IR$.", ref: "C1", quote: "the current through a conductor is proportional to the voltage across it" }] }] });

/** What a model answers to "solve this". */
const SOLVED = JSON.stringify({
  problem: "Find the eigenvalues", givens: [], find: "the eigenvalues", concept: "Definition",
  steps: [{ title: "Eigenvalues", explain: "From the characteristic equation.", compute: "r = eigenvals([[2,1,0],[1,3,1],[0,1,5]])" }],
  final: { names: ["r"], compute: "r", check: "eigenvals([[2,1,0],[1,3,1],[0,1,5]])" },
});
const cited = { easier: "Say it simply", ref: "C1", quote: "Ohm's law" };
const VIVA = JSON.stringify({ questions: [
  { question: "What does Ohm's law say?", points: ["Current is proportional to voltage"], model: "The current is proportional to the voltage.", ...cited },
  { question: "Why does resistance matter?", points: ["It limits the current", "It sets how much heat there is"], model: "It limits the current and sets the heat.", ...cited },
] });
const GATE = JSON.stringify({ questions: [
  { type: "one", question: "What happens to the current when the resistance doubles?", options: ["It halves", "It doubles", "It stays", "It stops"], explanations: ["True. I = V/R.", "False.", "False.", "False."], answer: 0, marks: 1, ...cited },
  { type: "many", question: "Which statements about a resistor are true?", options: ["V = IR", "I = VR", "P = VI", "P = V/I"], explanations: ["True.", "False.", "True.", "False."], answers: [0, 2], marks: 2, ...cited },
  { type: "number", question: "A 12 V source drives 2 kilohm and 4 kilohm in series. Find the current in mA.", unit: "mA", working: "$I = V/R$", compute: "12 / (2000 + 4000)", value: 2, marks: 2, ...cited },
] });
const SECOND = JSON.stringify({ answers: [{ question: 1, working: "", right: ["A", "C"] }, { question: 2, working: "", right: [], compute: "12 / 6000", value: 2 }] });
const heard = (said, words) => JSON.stringify({ points: [{ n: 1, words, said }], wrong: "", follow: "How exactly do they go together?" });

const reply = (messages) => {
  const all = JSON.stringify(messages);
  if (/preparing a viva/.test(all)) return VIVA;
  if (/GATE-style/.test(all)) return GATE;
  if (/Answer each multiple choice question/.test(all)) return JSON.stringify({ answers: [{ question: 1, working: "", right: ["A"] }] });
  if (/Answer each exam question/.test(all)) return SECOND;
  if (/one answer in an oral exam/.test(all)) return /They are proportional/.test(all) ? heard("full", "they are proportional") : heard("partly", "voltage and current go together");
  if (/like a good textbook/.test(all)) return SOLVED;
  return /The whole calculation/.test(all) ? '{"plan":"The eigenvalues are the roots of the characteristic equation.","compute":"eigenvals([[2,1,0],[1,3,1],[0,1,5]])"}' : NOTES;
};

/** Needed because the Anthropic SDK only talks to https. */
function certificate(dir) {
  const [key, cert] = [path.join(dir, "key.pem"), path.join(dir, "cert.pem")];
  if (!existsSync(cert)) {
    const exe = [process.env.OPENSSL, "C:/Program Files/Git/usr/bin/openssl.exe"].find((f) => f && existsSync(f)) ?? "openssl";
    spawnSync(exe, ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "3650", "-subj", "/CN=api.anthropic.com", "-keyout", key, "-out", cert], { stdio: "ignore", env: { ...process.env, MSYS_NO_PATHCONV: "1" } });
  }
  if (!existsSync(cert)) throw new Error("openssl was not found. Set OPENSSL to its path.");
  return { key: readFileSync(key), cert: readFileSync(cert) };
}

export async function serve(dist, dir) {
  /** What the stand-ins saw. */
  const seen = [];

  const site = http.createServer((q, r) => {
    const asked = path.join(dist, decodeURIComponent(new URL(q.url, "http://x").pathname));
    const hit = asked.startsWith(dist) && existsSync(asked) && statSync(asked).isFile();
    const root = q.url === "/";
    const file = hit ? asked : path.join(dist, root ? "index.html" : "404.html");
    r.writeHead(hit || root ? 200 : 404, { "content-type": TYPES[path.extname(file)] ?? "application/octet-stream" });
    r.end(readFileSync(file));
  });

  let busy = 0;
  const openAi = http.createServer(async (q, r) => {
    if (q.method === "OPTIONS") return r.writeHead(204, cors(q)).end();
    const body = await bodyOf(q);
    const slow = body.model === "slow" ? 200 : 25;
    seen.push({ to: "openai", auth: q.headers.authorization, body });
    if (body.model === "busy" && busy++ % 2 === 0) return r.writeHead(429, { ...cors(q), "retry-after": "1", "access-control-expose-headers": "retry-after" }).end("{}");
    if (body.model === "no-schema" && body.response_format) return r.writeHead(400, cors(q)).end('{"error":{"message":"response_format is not supported"}}');
    let gone = false;
    r.on("close", () => {
      if (r.writableEnded) return;
      gone = true;
      seen.push({ to: "openai", aborted: body.model });
    });
    const parts = /JSON Schema/.test(JSON.stringify(body.messages)) ? reply(body.messages).match(/.{1,40}/g) : WORDS;
    if (body.stream === false) {
      await wait(slow * parts.length);
      if (!gone) r.writeHead(200, { ...cors(q), "content-type": "application/json" }).end(JSON.stringify({ choices: [{ message: { content: parts.join("") }, finish_reason: "stop" }] }));
      return;
    }
    r.writeHead(200, { ...cors(q), "content-type": "text/event-stream" });
    for (const w of parts) {
      if (gone) return;
      r.write(`data: ${JSON.stringify({ choices: [{ delta: { content: w } }] })}\n\n`);
      await wait(slow);
    }
    r.end("data: [DONE]\n\n");
  });

  const anthropic = https.createServer(certificate(dir), async (q, r) => {
    // Like the real one: a browser is only let in when it sends the opt-in header.
    const name = "anthropic-dangerous-direct-browser-access";
    const direct = q.method === "OPTIONS" ? (q.headers["access-control-request-headers"] ?? "").includes(name) : q.headers[name] === "true";
    const h = direct ? cors(q) : {};
    if (q.method === "OPTIONS") return r.writeHead(204, h).end();
    seen.push({ to: "anthropic", key: (q.headers["x-api-key"] ?? q.headers.authorization)?.replace("Bearer ", ""), body: await bodyOf(q) });
    r.writeHead(200, { ...h, "content-type": "text/event-stream" });
    const event = (o) => r.write(`event: ${o.type}\ndata: ${JSON.stringify(o)}\n\n`);
    event({ type: "message_start", message: { id: "m", type: "message", role: "assistant", model: "x", content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } } });
    event({ type: "content_block_start", index: 0, content_block: { type: "text", text: "" } });
    for (const text of ["Hello ", "from ", "a ", "stand-in"]) event({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text } });
    event({ type: "content_block_stop", index: 0 });
    event({ type: "message_delta", delta: { stop_reason: "end_turn", stop_sequence: null }, usage: { output_tokens: 4 } });
    event({ type: "message_stop" });
    r.end();
  });

  const all = [[site, 3210], [openAi, 3212], [anthropic, 3213]];
  await Promise.all(all.map(([s, port]) => new Promise((ok, no) => s.once("error", no).listen(port, "127.0.0.1", ok))));
  return { seen, close: () => all.forEach(([s]) => (s.closeAllConnections(), s.close())) };
}
