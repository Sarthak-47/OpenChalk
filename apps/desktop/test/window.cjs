const fs = require("node:fs");

/** Drives the app's window from outside, over Chrome's debugging protocol. */
async function attach(port) {
  let page;
  for (let i = 0; i < 400 && !page; i++) {
    const list = await fetch(`http://127.0.0.1:${port}/json`).then((r) => r.json()).catch(() => []);
    page = list.find((x) => x.type === "page");
    if (!page) await new Promise((r) => setTimeout(r, 50));
  }
  if (!page) throw new Error("No window opened.");
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = reject;
  });
  let n = 0;
  const waiting = new Map();
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    waiting.get(d.id)?.(d);
    waiting.delete(d.id);
  };
  ws.onclose = () => waiting.forEach((f) => f({ error: "closed" }));
  const send = (method, params = {}) =>
    new Promise((r) => {
      waiting.set(++n, r);
      ws.send(JSON.stringify({ id: n, method, params }));
    });

  async function js(expression) {
    const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true, userGesture: true });
    const wrong = r.error ?? r.result?.exceptionDetails;
    if (wrong) throw new Error(JSON.stringify(wrong.exception?.description ?? wrong));
    return r.result.result.value;
  }
  async function until(expression, ms = 20_000) {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      const v = await js(expression).catch(() => null); // it may be between two pages
      if (v) return v;
      await new Promise((r) => setTimeout(r, 50));
    }
    throw new Error(`Waited too long for: ${expression}`);
  }
  async function shot(file) {
    const r = await send("Page.captureScreenshot", { format: "png" });
    fs.writeFileSync(file, Buffer.from(r.result.data, "base64"));
  }
  return { js, until, shot };
}
module.exports = { attach };
