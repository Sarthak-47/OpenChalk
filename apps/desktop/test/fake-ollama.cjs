// Pretends to be Ollama. FAKE_MODE: ready | empty | other (another program) | hang
const http = require("node:http");
function fake(mode, port) {
  const st = { mode, pulled: [], aborted: 0, chats: 0, auth: [] };
  const srv = http.createServer(async (req, res) => {
    if (st.mode === "hang") return;
    if (st.mode === "other") { res.setHeader("content-type", "text/html"); return res.end("<h1>Some other program</h1>"); }
    let body = ""; for await (const c of req) body += c;
    const json = (o) => { res.setHeader("content-type", "application/json"); res.end(JSON.stringify(o)); };
    if (req.url === "/api/version") return json({ version: "0.99.0-fake" });
    if (req.url === "/api/tags") return json({ models: [...(st.mode === "ready" ? ["qwen3.5:4b"] : []), ...st.pulled].map((name) => ({ name, size: 3.4e9 })) });
    if (req.url === "/v1/chat/completions") { st.chats++; st.auth.push(req.headers.authorization ?? ""); const b = JSON.parse(body);
      if (b.stream) { res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: "OpenChalk ready" } }] })}\n\n`); return res.end("data: [DONE]\n\n"); }
      return json({ choices: [{ message: { content: "OpenChalk ready" }, finish_reason: "stop" }] }); }
    if (req.url === "/api/pull") {
      const { model } = JSON.parse(body);
      res.on("close", () => { if (!res.writableFinished) st.aborted++; });
      const w = (o) => new Promise((r) => { res.write(JSON.stringify(o) + "\n"); setTimeout(r, 15); });
      await w({ status: "pulling manifest" });
      if (model === "missing:1b") { await w({ error: "pull model manifest: file does not exist" }); return res.end(); }
      if (model === "full:1b") { await w({ status: "pulling aa", digest: "sha256:aa", total: 100 }); await w({ error: "write: There is not enough space on the disk." }); return res.end(); }
      for (let i = 0; i <= 10; i++) { if (res.destroyed) return; await w({ status: "pulling aa", digest: "sha256:aa", total: 1000, completed: i * 100 }); if (model === "drop:1b" && i === 5) return res.destroy(); if (i > 4) await w({ status: "pulling bb", digest: "sha256:bb", total: 200, completed: (i - 4) * 33 }); }
      await w({ status: "verifying sha256 digest" }); await w({ status: "writing manifest" }); st.pulled.push(model); await w({ status: "success" });
      return res.end();
    }
    res.statusCode = 404; res.end();
  });
  return new Promise((r) => srv.listen(port, "127.0.0.1", () => r({ srv, st, close: () => { srv.closeAllConnections(); return new Promise((d) => srv.close(d)); } })));
}
module.exports = { fake };
if (require.main === module) fake(process.env.FAKE_MODE || "ready", Number(process.env.PORT) || 3232);
