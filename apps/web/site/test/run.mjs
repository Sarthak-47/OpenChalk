import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { launch, wait } from "./browser.mjs";
import { serve } from "./servers.mjs";

/**
 * The built website in a real browser: npm run test:site [-- chrome|edge ...]
 * Build it with "--mode test" first; that adds the hooks used here to look inside.
 */
const here = path.dirname(fileURLToPath(import.meta.url));
const web = path.join(here, "../..");
const dir = path.join(web, "../../.cache/site-test");
mkdirSync(dir, { recursive: true });
const SITE = "http://localhost:3210";
const SUBPAGES = ["", "/sources", "/notes", "/mindmap", "/formulas", "/live", "/tutor", "/teach", "/viva", "/podcast", "/cards", "/cards/picture", "/quiz", "/solve", "/test", "/mistakes", "/exam", "/gate", "/syllabus", "/map", "/progress", "/share"];

let bad = 0;
const ok = (name, pass, detail) => {
  if (!pass) bad++;
  console.log(`${pass ? "  ok  " : "  FAIL"} ${name}${pass || detail === undefined ? "" : `\n        ${JSON.stringify(detail)}`}`);
};
const part = async (name, f) => {
  try {
    await f();
  } catch (e) {
    ok(name, false, e.message.slice(0, 900));
  }
};

const api = (t, url, body, method = "POST") =>
  t.eval(
    async (u, b, m) => {
      const r = await fetch(u, m === "GET" ? {} : { method: m, headers: { "content-type": "application/json" }, body: JSON.stringify(b) });
      return { status: r.status, body: await r.json() };
    },
    url, body, method,
  );
const sql = (t, q, ...args) => t.eval((s, a) => __ask({ kind: "sql", sql: s, args: a }), q, args);
const heading = (t) => t.until(() => document.querySelector("h1")?.textContent);
const status = (t) => t.eval(() => __ask({ kind: "status" }));
/** Every line of a streamed reply, with when it came. */
const lines = (t, url, body) =>
  t.eval(
    async (u, b) => {
      const start = performance.now();
      const r = await fetch(u, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b) });
      const reader = r.body.pipeThrough(new TextDecoderStream()).getReader();
      const out = [];
      for (let x = await reader.read(); !x.done; x = await reader.read()) out.push({ at: performance.now() - start, text: x.value.trim() });
      return out;
    },
    url, body,
  );

async function run(browser, seen) {
  let b = await launch({ browser, dir });
  console.log(`\n${b.version}`);
  let t = await b.tab(`${SITE}/`);
  let id;
  const use = (model, more = {}) => api(t, "/api/settings", { provider: "groq", model, baseUrl: "http://localhost:3212/v1", apiKey: "test-key", under18: false, ...more }, "PUT");

  await part("first visit", async () => {
    await t.until(() => document.querySelector("h1")?.textContent === "Start with one subject");
    ok("opens with an empty library", (await sql(t, "SELECT count(*) n FROM study_sets"))[0].n === 0);
    ok("has the same tables as the app, up to date", (await sql(t, "PRAGMA user_version"))[0].user_version > 0 && (await sql(t, "PRAGMA foreign_keys"))[0].foreign_keys === 1);
    ok("says no AI is connected, and that most things work without", /No AI is connected/.test(await t.eval(() => document.querySelector(".notice")?.textContent)));
  });

  await part("demo", async () => {
    ok("the first screen offers no demo and no example text", await t.eval(() => !/demo/i.test(document.body.innerText) && !document.querySelector("[placeholder]")));
    const made = (await api(t, "/api/demo", {})).body.id;
    await t.eval((x) => location.assign(new URL(`/sets/${x}`, location.origin)), made);
    await t.until(() => location.pathname.startsWith("/sets/") && document.querySelector(".sb") && document.querySelector("h1"));
    id = (await t.eval(() => location.pathname)).split("/")[2];
    ok("the ready-made subject opens", id?.length === 36);
    ok("a bad request gets the app's own answer", (await api(t, "/api/sets", { title: "" })).status === 400);
    ok("an unknown subject is a 404", (await api(t, "/api/sets/nope", null, "GET")).status === 404);
  });

  await part("cards", async () => {
    const cards = await sql(t, "SELECT id, due FROM cards WHERE study_set_id = ? ORDER BY rowid", id);
    const r = await api(t, `/api/cards/${cards[0].id}`, { grade: "good" });
    ok("reviewing a card schedules it for later", r.status === 200 && r.body.fsrs.due > cards[0].due, r);
  });

  await part("pages", async () => {
    const wrong = [];
    for (const p of SUBPAGES) {
      await t.eval((h) => {
        performance.clearMarks();
        history.pushState(null, "", h);
        dispatchEvent(new PopStateEvent("popstate"));
      }, `/sets/${id}${p}`);
      await t.until(() => performance.getEntriesByType("mark").some((m) => m.name.startsWith("shown:")));
      await wait(60);
      const h1 = await t.eval(() => document.querySelector("h1")?.textContent);
      if (!h1 || /broke|not found/i.test(h1)) wrong.push([p, h1]);
    }
    ok(`all ${SUBPAGES.length} pages of a subject open`, wrong.length === 0, wrong);
    await t.go(`${SITE}/sets/not-a-set/cards`);
    ok("a wrong address says so", /not found/i.test(await heading(t)));
    await t.go(`${SITE}/sets/${id}/cards`);
    ok("a link straight to a page works", Boolean(await heading(t)));
    await t.eval(() => localStorage.setItem("openchalk:theme", "{damaged"));
    await t.go(`${SITE}/`);
    ok("a damaged saved setting does not stop the app", Boolean(await heading(t)));
    await t.eval(() => localStorage.removeItem("openchalk:theme"));
    ok("nothing was blocked or went wrong while opening them", !t.logs.some((l) => /exception|Content Security|^error: (?!Failed to load resource: the server responded with a status of 404)/i.test(l)), t.logs.slice(0, 5));
  });

  await part("settings", async () => {
    await t.go(`${SITE}/settings`);
    await t.until(() => document.querySelector("#provider"));
    ok("offers online services only", (await t.eval(() => [...document.querySelectorAll("#provider option")].map((o) => o.value))).join() === "openai,anthropic,openrouter,groq");
    ok("cannot be saved before the age question is answered", await t.eval(() => document.querySelector("button.primary").disabled));
    await t.eval(() => document.querySelectorAll("input[name=age]")[0].click());
    ok("under 18 can choose OpenAI", await t.until(() => !document.querySelector("button.primary").disabled));
    const no = await use("fast", { under18: true });
    ok("under 18 cannot choose Groq", no.status === 400 && /18 or over/.test(no.body.error), no);
  });

  await part("checked maths", async () => {
    await use("fast");
    t.logs.length = 0;
    const solve = async (problem) => {
      const from = Date.now();
      const r = await api(t, `/api/sets/${id}/solve`, { action: "solve", problem });
      return { ...r.body.solution, seconds: (Date.now() - from) / 1000, status: r.status };
    };
    const first = await solve("Find the eigenvalues of [[2,1,0],[1,3,1],[0,1,5]].");
    ok("a problem is worked out by SymPy, and checked", first.verified === true && first.answerCheck?.ok === true && /5\.\d+.*1\.\d+/.test(first.answer), first);
    const compare = (answerExpr, answer) => api(t, `/api/sets/${id}/solve`, { action: "answer", solution: { ...first, answer: answerExpr, answerExpr, answerCheck: null, answerValues: undefined }, answer });
    ok("the same answer in another form counts", (await compare("(x+1)^2", "x^2+2x+1")).body.ok === true);
    const from = Date.now();
    const stuck = await compare("(a+b+c+d+f+g)^22", "(a+b+c+d+f)^22+g");
    ok("a comparison that never ends is given up, and says so", Date.now() - from < 8000 && /could not check/.test(stuck.body.reason), stuck);
    const again = await solve("Find the eigenvalues of [[2,1,0],[1,3,1],[0,1,5]].");
    ok("and the next one works", again.verified === true, again);
    ok("nothing was blocked", !t.logs.some((l) => /Content Security|not available/i.test(l)), t.logs.slice(0, 5));
    console.log(`         first ${first.seconds.toFixed(1)} s, after a stuck one ${again.seconds.toFixed(1)} s`);
  });

  await part("taking work out and in", async () => {
    await t.go(`${SITE}/sets/${id}/share`);
    await t.until(() => document.querySelector("a[href*='what=share']"));
    await t.eval(() => document.querySelector("a[href*='what=share']").click());
    const shared = readFileSync(await b.saved(".openchalk"), "utf8");
    const back = await t.eval(async (text) => (await fetch("/api/import", { method: "POST", body: new File([text], "x.openchalk") })).json(), shared);
    ok("a shared subject saves and opens again", back.id?.length === 36, back);
    const decks = await t.eval(
      async (b64, u) => {
        const take = async (to, file) => {
          const f = new FormData();
          f.append("file", file);
          return (await fetch(`/api/sets/${to}/cards/import`, { method: "POST", body: f })).json();
        };
        const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
        const fresh = async (title) => (await (await fetch("/api/sets", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ title }) })).json()).id;
        const a = await fresh("From Anki"), c = await fresh("And back");
        const first = await take(a, new File([bytes], "deck.apkg")), twice = await take(a, new File([bytes], "deck.apkg"));
        const ours = await (await fetch(`/api/sets/${a}/export?what=cards&format=anki`)).blob();
        const own = await take(c, new File([ours], "ours.apkg"));
        const begun = await (await fetch("/api/import", { method: "POST", body: new File([bytes], "deck.apkg") })).json();
        return { first, twice, own, a, c, begun, mine: (await (await fetch(u)).blob()).size };
      },
      readFileSync(path.join(here, "../../src/lib/anki/fixtures/new.apkg")).toString("base64"), `/api/sets/${id}/export?what=cards&format=anki`,
    );
    ok("a deck from Anki comes in once, with its pictures and progress", decks.first.added === 10 && decks.first.pictures === 2 && decks.first.learned === 3 && decks.twice.added === 0, decks);
    ok("and goes out as a deck again", decks.own.added === 10 && decks.own.pictures === 2 && decks.own.learned === 3 && decks.mine > 1000, decks);
    ok("a deck alone becomes a subject with its name", decks.begun.cards && (await sql(t, "SELECT title FROM study_sets WHERE id = ?", decks.begun.id))[0]?.title === "Engineering", decks.begun);
    await t.go(`${SITE}/sets/${decks.begun.id}/cards`);
    await t.until(() => { const s = [...document.querySelectorAll("summary")].find((x) => /edit your deck/.test(x.textContent)); s?.click(); return Boolean(s); });
    ok("its pictures show", await t.until(() => [...document.querySelectorAll(".card-picture img")].some((i) => i.naturalWidth === 40)), await t.eval(() => document.body.innerText.slice(0, 600)));
    for (const s of [decks.a, decks.c, decks.begun.id]) await api(t, `/api/sets/${s}`, undefined, "DELETE");
    const round = await t.eval(async () => {
      const copy = await (await fetch("/api/backup")).blob();
      const r = await fetch("/api/backup", { method: "POST", body: copy });
      return { size: copy.size, status: r.status, body: await r.json() };
    });
    ok("the whole library saves and joins without doubling", round.status === 200 && round.size > 1000 && (await sql(t, "SELECT count(*) n FROM study_sets WHERE id = ?", id))[0].n === 1, round);
  });

  await part("files", async () => {
    for (const [name, type, words] of [["a.pdf", "application/pdf", '"fourier" OR "periodic"'], ["a.pptx", "", '"bernoulli"'], ["a.docx", "", '"entropy"']]) {
      const said = await t.eval(
        async (b64, n, ty, u) => {
          const f = new FormData();
          f.append("files", new File([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], n, { type: ty }));
          return (await (await fetch(u, { method: "POST", body: f })).text()).trim().split("\n").at(-1);
        },
        readFileSync(path.join(here, "fixtures", name)).toString("base64"), name, type, `/api/sets/${id}/sources`,
      );
      ok(`${name} is read and can be searched`, (await sql(t, "SELECT text FROM chunks_fts WHERE chunks_fts MATCH ?", words)).length === 1, said);
    }
    const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
    await api(t, `/api/sets/${id}/cards/occlusion`, { title: "Pic", image: `data:image/png;base64,${png}`, boxes: [{ x: 0, y: 0, w: 0.5, h: 0.5, label: "A" }] });
    const [image] = await sql(t, "SELECT id, length(data) n FROM images WHERE id NOT LIKE 'file-%'");
    const got = await t.eval((u) => fetch(u).then(async (r) => [r.headers.get("content-type"), (await r.blob()).size]), `/api/images/${image.id}`);
    ok("a picture card keeps its picture", got[0] === "image/png" && got[1] === image.n, got);
    const [pdf] = await sql(t, "SELECT id FROM sources WHERE name = 'a.pdf'");
    const chat = (await api(t, "/api/chats", { setId: id, type: "slide", title: "Slides", source: pdf.id })).body;
    t.logs.length = 0;
    await t.go(`${SITE}/sets/${id}/chat/${chat.thread}`);
    const drawn = await t.until(() => {
      const c = document.querySelector(".sheet canvas");
      if (!c || !document.querySelector(".tutor-pen")) return false;
      const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
      return d.some((v, i) => i % 4 === 0 && v < 100);
    }).catch(() => false);
    ok("the pages of a PDF are drawn as they are", Boolean(drawn), t.logs.slice(0, 5));
  });

  await part("AI", async () => {
    const s = await use("fast");
    ok("the key is kept and never shown again", s.status === 200 && s.body.config.hasKey && !JSON.stringify(s.body).includes("test-key"), s);
    const notes = await lines(t, `/api/sets/${id}/generate`, { kind: "notes" });
    ok("making notes reports as it goes", notes.length >= 2 && notes.at(-1).at - notes[0].at > 100 && notes.at(-1).text.includes('"done"'), notes);
    const asked = seen.findLast((x) => x.body?.response_format);
    ok("Groq is held to a schema, without streaming", asked?.body.stream === false && asked.auth === "Bearer test-key", asked?.body);
    await t.go(`${SITE}/sets/${id}/notes`);
    ok("the notes appear, with their maths", Boolean(await t.until(() => document.querySelector(".katex"))));
    const tutor = await lines(t, `/api/sets/${id}/tutor`, { thread: "main", message: "What is the voltage divider?" });
    ok("the tutor's reply comes word by word", tutor.length > 10, tutor.length);
    await use("busy");
    ok("a busy service is asked again", (await lines(t, `/api/sets/${id}/tutor`, { thread: "main", message: "And again?" })).length > 10);
    await use("no-schema");
    ok("a model without schemas still makes notes", (await lines(t, `/api/sets/${id}/generate`, { kind: "notes" })).at(-1).text.includes('"done"'));

    await use("slow");
    const aborted = () => seen.filter((x) => x.aborted).length;
    const before = aborted();
    const other = (await api(t, "/api/demo", {})).body.id;
    const two = await t.eval(
      async (a, d) => {
        const go = async (x, signal) => {
          const r = await fetch(`/api/sets/${x}/generate`, { method: "POST", signal, headers: { "content-type": "application/json" }, body: '{"kind":"notes"}' });
          const reader = r.body.pipeThrough(new TextDecoderStream()).getReader();
          let out = "";
          for (let c = await reader.read(); !c.done; c = await reader.read()) out += c.value;
          return out;
        };
        const stop = new AbortController();
        const one = go(a, stop.signal).catch((e) => e.name);
        const second = go(d);
        setTimeout(() => stop.abort(), 400);
        return [await one, (await second).trim().split("\n").at(-1).slice(0, 60)];
      },
      id, other,
    );
    await wait(300);
    ok("stopping one job stops its request and leaves the other alone", two[0] === "AbortError" && two[1].includes('"done"') && aborted() - before === 1, [two, aborted() - before]);
    ok("a stopped job can be started again", (await lines(t, `/api/sets/${id}/generate`, { kind: "notes" })).at(-1).text.includes('"done"'));

    await api(t, "/api/settings", { provider: "anthropic", model: "claude-haiku-5-5", apiKey: "fake-key", under18: false }, "PUT");
    const a = await api(t, "/api/settings/test", {});
    const sent = seen.findLast((x) => x.to === "anthropic");
    ok("Claude answers straight to the browser", a.body.ok && a.body.reply === "Hello from a stand-in", a.body);
    ok("Claude Haiku gets only settings it accepts", sent?.key === "fake-key" && sent.body.output_config.effort === "low" && !("temperature" in sent.body) && !("fallbacks" in sent.body), sent);
  });

  await part("code", async () => {
    await use("fast");
    t.logs.length = 0;
    await t.go(`${SITE}/code`);
    ok("the Code page lists its problems", (await t.until(() => document.querySelectorAll(".problem-topics li").length)) >= 60);
    await t.go(`${SITE}/code/max-min`);
    const press = (text) => t.until((x) => {
      const b = [...document.querySelectorAll("button")].find((e) => e.textContent.trim() === x && !e.disabled);
      b?.click();
      return !!b;
    }, 20_000, text);
    const write = (code) => t.eval((c) => {
      const a = document.querySelector(".editor textarea");
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set.call(a, c);
      a.dispatchEvent(new Event("input", { bubbles: true }));
    }, code);
    const name = await t.until(() => /def (\w+)/.exec(document.querySelector(".editor textarea")?.value ?? "")?.[1]);
    await press("Run the tests");
    ok("Python runs, and the unfinished start fails its tests", /\d of \d+ tests pass/.test(await t.until(() => document.querySelector(".results h2")?.textContent, 40_000)));
    await press("Watch it run");
    ok("the run plays on the board", Boolean(await t.until(() => document.querySelector(".player-board .cells") && Number(document.querySelector(".reel input").value) > 0, 20_000)));
    await write(`def ${name}(nums):\n    low = high = nums[0]\n    for x in nums:\n        low, high = min(low, x), max(high, x)\n    return [high, low]\n`);
    await press("Run the tests");
    ok("a right answer passes, and its growth is measured", /O\(n\)/.test(await t.until(() => document.querySelector(".growth p")?.textContent, 20_000)));
    await write("while True:\n    pass\n");
    await press("Run the tests");
    ok("a loop that never ends is stopped", /never finished|too long/.test(await t.until(() => document.querySelector(".lab-main .notice.bad")?.textContent, 20_000)));
    await write("print('kept')\n");
    ok("code is saved as it is written, and the pass stays", Boolean(await t.until(async () => {
      const [w] = await __ask({ kind: "sql", sql: "SELECT * FROM code_work", args: [] });
      return w?.code === "print('kept')\n" && w.passes === 1;
    }, 10_000)));
    await t.go(`${SITE}/code/np-gradient`);
    await t.until(() => Boolean(document.querySelector(".editor textarea")));
    await write("import numpy as np\n\n\ndef gradient(X, y, w):\n    X, y, w = np.array(X, dtype=float), np.array(y, dtype=float), np.array(w, dtype=float)\n    error = X @ w - y\n    return 2 / len(y) * X.T @ error\n");
    await press("Run the tests");
    ok("numpy loads and a machine learning problem passes", /^All/.test(await t.until(() => document.querySelector(".results h2")?.textContent, 40_000)));
    await press("Watch it run");
    ok("its arrays are drawn with their shapes", Boolean(await t.until(() => {
      const r = document.querySelector(".reel input");
      if (!r) return false;
      if (Number(r.value) < 2) document.querySelector('button[aria-label="One line on"]')?.click();
      return [...document.querySelectorAll(".fig .shape")].some((e) => e.textContent === "3 × 2");
    }, 20_000)));
    await t.go(`${SITE}/code/sql-left`);
    await t.until(() => Boolean(document.querySelector(".editor textarea")));
    await press("Check it");
    ok("a query is checked, and the missing row is pointed out", /Research/.test(await t.until(() => document.querySelector(".compare .row-off")?.textContent, 40_000)));
    await write("SELECT d.name, COUNT(e.id)\nFROM dept d\nLEFT JOIN emp e ON e.dept = d.id\nGROUP BY d.id, d.name\n");
    await press("Watch it run");
    ok("the query plays in the order a database works", (await t.until(() => [...document.querySelectorAll(".trail button")].map((b) => b.textContent).join(), 20_000)) === "FROM,LEFT JOIN,GROUP BY,SELECT");
    await press("Check it");
    ok("the right query passes on every set", /^Right/.test(await t.until(() => document.querySelector(".results h2.yes")?.textContent, 20_000)));
    ok("nothing was blocked while running it", !t.logs.some((l) => /exception|Content Security/i.test(l)), t.logs.slice(0, 5));
  });

  await part("numericals", async () => {
    await use("fast");
    t.logs.length = 0;
    await t.go(`${SITE}/numericals?course=Databases&course=Operating+systems`);
    ok("the list shows the courses asked for", (await t.until(() => [...document.querySelectorAll(".drills h3")].map((h) => h.firstChild.textContent.trim()).join())) === "Operating systems,Databases");
    await t.go(`${SITE}/numericals/cpu-scheduling?level=2&q=7`);
    const press = (text) => t.until((x) => {
      const b = [...document.querySelectorAll("main button")].find((e) => e.textContent.trim() === x && !e.disabled);
      b?.click();
      return !!b;
    }, 20_000, text);
    const fill = (values) => t.eval((v) => document.querySelectorAll(".drill-in input").forEach((a, i) => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(a, v[i]);
      a.dispatchEvent(new Event("input", { bubbles: true }));
    }), values);
    const tries = (n) => t.until(async (n) => {
      const r = await __ask({ kind: "sql", sql: "SELECT level, number, correct, helped FROM drill_tries ORDER BY created_at", args: [] });
      return r.length >= n && r.map((x) => [x.level, x.number, x.correct, x.helped].join("-")).join();
    }, 10_000, n);
    await press("Work it out on the board");
    await press("Show all");
    ok("the board shows the timeline and every step", (await t.until(() => document.querySelectorAll(".worked-out li").length > 1 && document.querySelectorAll(".worked-out .dg-bar").length)) > 2);
    const right = await t.eval(() => [...document.querySelectorAll(".drill-note b")].map((b) => b.textContent));
    await press("Why this step?");
    ok("the tutor explains a step", Boolean(await t.until(() => document.querySelector(".tutor-says .md")?.textContent, 20_000)));
    ok("looking it up is no right answer", (await tries(1)) === "2-7-0-1");
    await t.go(`${SITE}/numericals/cpu-scheduling?level=2&q=7`);
    await t.until(() => document.querySelectorAll(".drill-in input").length > 1);
    await fill(right.map(() => "0.5"));
    await press("Check");
    ok("a wrong answer is marked", (await t.until(() => document.querySelectorAll('.drill-field[data-state="no"]').length)) === right.length);
    await press("Another one");
    ok("another one has the next number", /Question 8$/.test(await t.until(() => { const s = document.querySelector(".lab-side .small")?.textContent; return s !== "Question 7" && s; })));
    await t.go(`${SITE}/numericals/cpu-scheduling?level=2&q=7`);
    await t.until(() => document.querySelectorAll(".drill-in input").length > 1);
    await fill(right);
    await press("Check");
    ok("the same question has the same answer, and it is right", /^Right/.test(await t.until(() => document.querySelector(".drill-said")?.textContent)));
    ok("each first answer is kept", (await tries(3)) === "2-7-0-1,2-7-0-0,2-7-1-0");
    ok("nothing went wrong on the way", !t.logs.some((l) => /exception|Content Security/i.test(l)), t.logs.slice(0, 5));
  });

  await part("viva", async () => {
    await use("fast");
    t.logs.length = 0;
    await t.go(`${SITE}/sets/${id}/viva`);
    const press = (text) => t.until((x) => {
      const b = [...document.querySelectorAll("main button")].find((e) => e.textContent.trim() === x && !e.disabled);
      b?.click();
      return !!b;
    }, 20_000, text);
    const asked = (text) => t.until((x) => document.querySelector(".asks h2")?.textContent === x, 20_000, text);
    const say = async (text) => {
      await t.until((c) => {
        const a = document.querySelector(".viva textarea");
        if (!a || a.disabled) return false;
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set.call(a, c);
        a.dispatchEvent(new Event("input", { bubbles: true }));
        return true;
      }, 10_000, text);
      await press("Done");
    };
    await press("3");
    await press("Start the viva");
    ok("the examiner asks the first question", Boolean(await asked("What does Ohm's law say?")));
    ok("and does not show what it listens for", !(await t.eval(() => document.body.textContent)).includes("proportional"));
    await say("Um, voltage and current go together");
    ok("a thin answer is followed up", Boolean(await asked("How exactly do they go together?")));
    await say("They are proportional");
    await asked("Why does resistance matter?");
    await press("I don't know");
    ok("the end shows each point, and the miss became a card", Boolean(await t.until(() => document.querySelectorAll(".heard li").length === 3 && /in your flashcards/.test(document.querySelector("main").textContent), 20_000)) && (await sql(t, "SELECT front FROM cards WHERE front = ?", "Why does resistance matter?")).length === 1);
    await t.go(`${SITE}/sets/${id}/mistakes`);
    await press("Mixed it up");
    ok("the mistake is kept, and so is why it happened", Boolean(await t.until(async () => (await __ask({ kind: "sql", sql: "SELECT why FROM attempts WHERE question = 'Why does resistance matter?'", args: [] }))[0]?.why === "mixed", 10_000)));
    ok("nothing went wrong on the way", !t.logs.some((l) => /exception|Content Security/i.test(l)), t.logs.slice(0, 5));
  });

  await part("GATE-style paper", async () => {
    await use("fast");
    t.logs.length = 0;
    await t.go(`${SITE}/sets/${id}/gate`);
    const press = (text) => t.until((x) => {
      const b = [...document.querySelectorAll("main button")].find((e) => e.textContent.trim() === x && !e.disabled);
      b?.click();
      return !!b;
    }, 20_000, text);
    const tick = (text) => t.until((x) => {
      const o = [...document.querySelectorAll(".option")].find((e) => e.textContent.includes(x));
      o?.querySelector("input").click();
      return !!o;
    }, 10_000, text);
    await press("10");
    await press("Set the paper");
    await press("Start the clock");
    ok("only questions that were worked out twice get in, each once", (await t.until(() => document.querySelectorAll(".qnav button").length, 10_000)) === 3);
    await tick("It doubles");
    await press("Next");
    await tick("V = IR");
    await tick("P = VI");
    await t.reload();
    await t.until(() => document.querySelectorAll(".qnav .done").length === 2, 20_000);
    ok("the answers and the clock survive a reload", /^\d+:\d\d left/.test(await t.eval(() => document.querySelector("[role=timer]").textContent)));
    await press("3");
    await t.until(() => {
      const a = document.querySelector(".gate input:not([type])") ?? document.querySelector(".gate input[inputmode]");
      if (!a) return false;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(a, "2.0");
      a.dispatchEvent(new Event("input", { bubbles: true }));
      return true;
    }, 10_000);
    await t.eval(() => void (globalThis.confirm = () => true));
    await press("Hand in");
    ok("it is marked with a third off for the wrong one", (await t.until(() => document.querySelector("main .score")?.textContent, 20_000)) === "3.67/5");
    ok("and the mistake is kept with what was answered", (await sql(t, "SELECT given FROM attempts WHERE activity = 'gate' AND correct = 0")).map((x) => /It doubles/.test(x.given)).join() === "true");
    ok("nothing went wrong on the way", !t.logs.some((l) => /exception|Content Security/i.test(l)), t.logs.slice(0, 5));
  });

  await part("syllabus", async () => {
    t.logs.length = 0;
    await t.go(`${SITE}/sets/${id}/syllabus`);
    await t.until(() => {
      const a = document.querySelector("#syllabus");
      if (!a) return false;
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set.call(a, "UNIT I DC Circuits (8 hours): Ohm's law, Zener regulators\nUNIT II Machines 9\nInduction motors - Slip rings\nText Books: Hayt");
      a.dispatchEvent(new Event("input", { bubbles: true }));
      return true;
    }, 20_000);
    await t.until(() => {
      const b = [...document.querySelectorAll("main button")].find((e) => e.textContent.trim() === "Save the syllabus" && !e.disabled);
      b?.click();
      return !!b;
    }, 10_000);
    const row = (name) => t.until((x) => [...document.querySelectorAll(".unit li")].find((e) => e.textContent.startsWith(x))?.textContent, 20_000, name);
    const ohm = await row("Ohm's law");
    const motor = await row("Induction motors");
    ok("a pasted syllabus shows what the material covers and what it does not", !/Nothing on it yet/.test(ohm) && /Nothing on it yet/.test(motor), [ohm, motor]);
    await t.eval(() => [...document.querySelectorAll(".unit li")].find((e) => e.textContent.startsWith("Slip rings")).querySelector("input").click());
    await t.until(() => /You said you know it/.test(document.querySelector("main").textContent), 10_000);
    await t.reload();
    ok("a topic ticked as known stays known", /You said you know it/.test(await row("Slip rings")));
    ok("nothing went wrong on the way", !t.logs.some((l) => /exception|Content Security/i.test(l)), t.logs.slice(0, 5));
  });

  await part("keeping work", async () => {
    const count = async () => JSON.stringify(await sql(t, "SELECT (SELECT count(*) FROM study_sets) s, (SELECT count(*) FROM cards) c, (SELECT count(*) FROM reviews) r, (SELECT count(*) FROM chunks_fts) f"));
    const was = await count();
    await t.reload();
    await wait(200);
    await t.until(() => globalThis.__ask && document.querySelector("h1"));
    ok("everything is there after a reload", (await count()) === was);
    await b.close();
    b = await launch({ browser, dir, fresh: false });
    t = await b.tab(`${SITE}/sets/${id}/cards`);
    await heading(t);
    ok("and after the browser is closed and opened", (await count()) === was);

    const q = `SELECT c.id, bm25(chunks_fts) score FROM chunks_fts f JOIN chunks c ON c.id = f.chunk_id WHERE chunks_fts MATCH '"voltage" OR "divider" OR "current"' ORDER BY score`;
    const inBrowser = await sql(t, q);
    const b64 = await t.eval(async () => {
      const u = await __ask({ kind: "backup" });
      let s = "";
      for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode(...u.subarray(i, i + 32768));
      return btoa(s);
    });
    const file = path.join(dir, `library-${browser}.db`);
    writeFileSync(file, Buffer.from(b64, "base64"));
    const node = new DatabaseSync(file, { readOnly: true });
    const inApp = node.prepare(q).all();
    node.close();
    ok("the app reads the same library and finds the same passages", inApp.length > 0 && inApp.every((x, i) => x.id === inBrowser[i].id && Math.abs(x.score - inBrowser[i].score) < 1e-9));
  });

  await part("copies in a folder", async () => {
    // A folder of the browser's own stands in for one the student picks: the window for that cannot be driven.
    const names = () => t.eval(async () => {
      const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle("picked", { create: true });
      const out = [];
      for await (const [n] of dir.entries()) out.push(n);
      return out;
    });
    const folder = () => t.eval(async () => __folder(await (await navigator.storage.getDirectory()).getDirectoryHandle("picked", { create: true })));
    await folder();
    const [mine] = await names();
    ok("a copy is written at once, under this device's name", /^OpenChalk [\w-]+\.openchalk-backup$/.test(mine), mine);

    // Another device's file arrives: the same library plus one subject.
    const extra = (await api(t, "/api/sets", { title: "From my laptop" })).body.id;
    await t.eval(async () => {
      const blob = await (await fetch("/api/backup")).blob();
      const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle("picked");
      const w = await (await dir.getFileHandle("OpenChalk laptop.openchalk-backup", { create: true })).createWritable();
      await w.write(blob);
      await w.close();
    });
    await t.eval(() => __ask({ kind: "sql", sql: "DELETE FROM study_sets WHERE title = 'From my laptop'", args: [] }));
    await t.eval(() => __ask({ kind: "sql", sql: "DELETE FROM deletions", args: [] }));
    await folder();
    ok("work another device saved there is joined in", (await sql(t, "SELECT count(*) n FROM study_sets WHERE id = ?", extra))[0].n === 1);
    ok("and only this device's own file is written", (await names()).length === 2);
    await t.go(`${SITE}/settings`);
    ok("Settings says where copies go", /picked/.test(await t.until(() => [...document.querySelectorAll(".notice")].find((x) => /Copies go to/.test(x.textContent))?.textContent)));
    await t.shot(`settings-${browser}.png`);
  });

  await part("several tabs", async () => {
    await use("slow");
    const t2 = await b.tab(`${SITE}/sets/${id}/cards`);
    await heading(t2);
    const first = (await status(t)).leader;
    ok("a second tab works, through the first", (await status(t2)).leader === first);
    const made = await api(t2, "/api/sets", { title: "From tab two" });
    ok("what one tab saves, the other sees", (await sql(t, "SELECT count(*) n FROM study_sets WHERE id = ?", made.body.id))[0].n === 1);

    await t2.eval((u) => {
      globalThis.__job = fetch(u, { method: "POST", headers: { "content-type": "application/json" }, body: '{"kind":"notes"}' })
        .then(async (r) => {
          const reader = r.body.getReader();
          while (!(await reader.read()).done);
          return "finished";
        })
        .catch((e) => e.message);
    }, `/api/sets/${id}/generate`);
    await wait(700);
    await t.close();
    const said = await t2.eval(() => __job);
    await t2.until(() => __ask({ kind: "status" }).then((s) => s.leader));
    const second = (await status(t2)).leader;
    ok("closing the first tab during a job: the second takes over and says what happened", second !== first && /closed while/.test(said), said);
    ok("nothing is damaged", (await api(t2, "/api/sets", { title: "After" })).status === 200 && (await sql(t2, "PRAGMA integrity_check"))[0].integrity_check === "ok");

    const t3 = await b.tab(`${SITE}/`);
    await heading(t3);
    void t2.send("Page.crash").catch(() => {});
    const third = await t3.until(async (old) => {
      const s = await Promise.race([__ask({ kind: "status" }), new Promise((r) => setTimeout(r, 1500))]);
      return s && s.leader !== old && s.leader;
    }, 15_000, second);
    ok("a crashed tab is replaced too", Boolean(third));

    const t4 = await b.tab(`${SITE}/`);
    await heading(t4);
    await t4.eval(() => __ask({ kind: "build", build: Date.now() + 1e6 }));
    ok("a newer version gets the library from a tab left open", Boolean(await t4.until(async (old) => (await __ask({ kind: "status" })).leader !== old, 15_000, third)));
    ok("and the old tab asks to be reloaded", Boolean(await t3.until(() => document.querySelector(".updated"))));
    await t4.close();
    await t3.reload();
    await wait(300);
    await heading(t3);

    const many = await Promise.all([1, 2, 3, 4].map(() => b.tab(`${SITE}/sets/${id}`)));
    await Promise.all(many.map(heading));
    const wrote = await Promise.all(many.map((x, i) => api(x, "/api/sets", { title: `Many ${i}` })));
    ok("five tabs can save at once", wrote.every((r) => r.status === 200) && (await sql(t3, "SELECT count(*) n FROM study_sets WHERE title LIKE 'Many%'"))[0].n === 4);
    await t3.shot(`home-${browser}.png`);
  });

  await b.close();
}

const servers = await serve(path.join(web, "dist/test"), dir);
const asked = process.argv.slice(2);
for (const browser of asked.length ? asked : ["chrome"]) await run(browser, servers.seen);
servers.close();
console.log(bad ? `\n${bad} failed` : "\nAll passed");
process.exit(bad ? 1 : 0);
