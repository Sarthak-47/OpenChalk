// Runs the unmodified Next standalone server inside an Electron utility process, and
// refuses every request that does not carry this launch's secret (other programs, other browsers).
const crypto = require("node:crypto");
const http = require("node:http");
const path = require("node:path");
const { DatabaseSync } = require("node:sqlite");
const { pathToFileURL } = require("node:url");

let engineUrl = "";
const hmac = (secret, s) => crypto.createHmac("sha256", secret).update(s).digest("hex");

function guard({ secret, header }) {
  const want = Buffer.from(secret);
  const ok = (req) => {
    const got = Buffer.from(String(req.headers[header] ?? ""));
    return got.length === want.length && crypto.timingSafeEqual(got, want);
  };
  const emit = http.Server.prototype.emit;
  http.Server.prototype.emit = function (event, req, res, ...rest) {
    if (event === "request" || event === "checkContinue" || event === "checkExpectation") {
      const m = /^\/__desktop\/health\?n=([0-9a-f]{32})$/.exec(req.url ?? "");
      if (m) { res.end(hmac(secret, m[1])); return true; }
      if (!ok(req)) {
        res.writeHead(403, { "content-type": "text/plain; charset=utf-8", connection: "close" });
        res.end("Open OpenChalk from its own window.");
        return true;
      }
      delete req.headers[header];
    } else if (event === "upgrade" || event === "connect") {
      res.destroy(); // here "res" is the socket; the built app uses neither
      return true;
    }
    return emit.call(this, event, req, res, ...rest);
  };

  // The engine asks for the same secret.
  const realFetch = globalThis.fetch;
  globalThis.fetch = (input, init) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : "";
    if (!engineUrl || !url.startsWith(`${engineUrl}/`)) return realFetch(input, init);
    const headers = new Headers(init?.headers);
    headers.set(header, secret);
    return realFetch(input, { ...init, headers });
  };
}

process.parentPort.on("message", ({ data }) => {
  if (data.type === "engine") {
    engineUrl = data.url;
    process.env.OPENCHALK_ENGINE_URL = data.url;
  } else if (data.type === "stop") {
    try { globalThis.openchalkLastCopy?.(); } catch (e) { console.error("copy", e.message); } // set by lib/db
    try {
      // Bring everything into openchalk.db, so a student who copies that one file has the whole library.
      const db = new DatabaseSync(path.join(process.env.OPENCHALK_DATA_DIR, "openchalk.db"));
      db.exec("PRAGMA busy_timeout = 1500; PRAGMA wal_checkpoint(TRUNCATE)");
      db.close();
    } catch (e) { console.error("checkpoint", e.message); }
    process.exit(0);
  } else if (data.type === "start") {
    Object.assign(process.env, data.env, {
      NODE_ENV: "production", NEXT_TELEMETRY_DISABLED: "1", PORT: String(data.port), HOSTNAME: "127.0.0.1",
      OPENCHALK_ENGINE_URL: process.env.OPENCHALK_ENGINE_URL || "http://127.0.0.1:9", // none yet
    });
    guard(data);
    process.chdir(path.dirname(data.serverFile));
    import(pathToFileURL(data.serverFile).href).catch((e) => { console.error(e); process.exit(1); });
  }
});
