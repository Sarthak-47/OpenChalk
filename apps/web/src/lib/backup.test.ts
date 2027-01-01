/* eslint-disable @typescript-eslint/no-explicit-any -- rows as SQLite gives them */
import { existsSync, readdirSync } from "node:fs";
import path from "node:path";
import { gzipSync } from "node:zlib";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { reviewCard } from "./cards";
import { addTutorMessage, createStudySet, getArtifact, openDb, saveArtifact } from "./db";
import { LIMITS, readBackup, writeBackup } from "./backup";
import { mergeRows } from "./merge";
import { migrate, NewerLibrary, STEPS, versionOf } from "./db/migrate";
import { contents, oldLibrary, SECRET, tmp } from "./backup.fixture";

const plain = async (b: Blob) => new Response(b.stream().pipeThrough(new DecompressionStream("gzip"))).text();
const pack = (s: string) => new Blob([gzipSync(s)]);
async function file() {
  const o = oldLibrary(); migrate(o.db);
  return { ...o, text: await plain(await writeBackup(o.db, "dev")) };
}
const edit = async (table: string, change: (r: any) => void) => {
  const f = await file();
  return pack(f.text.split("\n").map((l) => { if (!l.startsWith(`["${table}"`)) return l; const v = JSON.parse(l); change(v[1]); return JSON.stringify(v); }).join("\n"));
};

describe("backup file", () => {
  it("has progress and never the API key or the settings", async () => {
    const f = await file();
    expect(f.text).not.toContain(SECRET);
    expect(f.text).not.toContain("groq");
    for (const t of ["reviews", "attempts", "tutor_messages", "images"]) expect(f.text).toContain(`["${t}"`);
  });

  it("a cut-off, altered or foreign file is refused before the library is touched", async () => {
    const f = await file();
    const whole = new Uint8Array(await (await writeBackup(f.db, "d")).arrayBuffer());
    const flipped = whole.slice(); flipped[whole.length >> 1] ^= 0xff;
    for (const bad of [new Blob([whole.slice(0, -200)]), new Blob([flipped]), new Blob([]), new Blob(["PK\x03\x04"]), pack("{}\n"), pack("null\n"), pack(f.text.split("\n").slice(0, 5).join("\n") + "\n"), pack(f.text + "\n"), pack(f.text + f.text)])
      await expect(readBackup(bad)).rejects.toThrow(/backup/);
  });

  it("a small file that unpacks to far more is stopped early", async () => {
    const row = `["deletions",{"kind":"sources","id":"x","deleted_at":"2026-01-01T00:00:00Z"}]\n`;
    const { createGzip } = await import("node:zlib");
    const { Readable } = await import("node:stream");
    for (const nl of [false, true]) {
      const mb = nl ? Buffer.from(row.repeat(Math.floor((1 << 20) / row.length))) : Buffer.alloc(1 << 20, "a");
      const parts: Buffer[] = [];
      for await (const p of Readable.from((function* () { yield Buffer.from('{"app":"openchalk","kind":"backup","format":1,"schema":2,"createdAt":"2026-01-01T00:00:00Z","device":"x"}\n'); for (let i = 0; i < 64; i++) yield mb; })()).pipe(createGzip())) parts.push(p as Buffer);
      const bomb = new Blob(parts as any);
      expect(bomb.size).toBeLessThan(1_000_000);
      // One endless line meets the line limit; short lines meet the total.
      await expect(readBackup(bomb, { ...LIMITS, unpacked: nl ? 20_000_000 : LIMITS.unpacked })).rejects.toThrow(nl ? "too large" : "damaged");
    }
    const f = await file();
    await expect(readBackup(pack(f.text), { ...LIMITS, unpacked: 500 })).rejects.toThrow("too large");
    await expect(readBackup(pack(f.text), { ...LIMITS, packed: 50 })).rejects.toThrow("too large");
    await expect(readBackup(pack(f.text), { ...LIMITS, rows: 3 })).rejects.toThrow("damaged");
  });

  it.each([
    ["study_sets", (r: any) => (r.id = "a' OR 1=1")], ["study_sets", (r: any) => (r.created_at = "soon")],
    ["cards", (r: any) => (r.fsrs = '{"due":"x"}')], ["cards", (r: any) => (r.fsrs = "{")], ["cards", (r: any) => (r.status = "free")], ["cards", (r: any) => (r.steps = '{"a":1}')],
    ["reviews", (r: any) => (r.grade = "best")], ["images", (r: any) => (r.mime = "image/svg+xml")], ["images", (r: any) => (r.data = "<svg>")],
    ["artifacts", (r: any) => (r.kind = "../x")], ["artifacts", (r: any) => (r.json = "[1")], ["tutor_messages", (r: any) => (r.role = "system")], ["attempts", (r: any) => (r.correct = "1")],
  ])("a malformed %s row is refused", async (table, change) => {
    await expect(readBackup(await edit(table, change))).rejects.toThrow("damaged");
  });

  it("unknown tables, settings and prototype names are refused; unknown columns are dropped", async () => {
    const f = await file();
    for (const t of ["settings", "sqlite_master", "__proto__", "constructor"]) {
      const l = f.text.trimEnd().split("\n"); l.splice(1, 0, JSON.stringify([t, { key: "provider", value: "x" }]));
      await expect(readBackup(pack(l.join("\n") + "\n"))).rejects.toThrow("damaged");
    }
    const { rows } = await readBackup(await edit("cards", (r) => { r["x) VALUES (1); DROP TABLE cards; --"] = 1; }));
    expect(Object.keys(rows.cards[0])).not.toContain("x) VALUES (1); DROP TABLE cards; --");
  });

  it("HTML is kept as text, for the page to escape", async () => {
    const { renderMarkdown } = await import("./markdown");
    const f = await file(); const evil = '<img src=x onerror="alert(1)"><script>alert(1)</script>';
    addTutorMessage(f.db, f.set, "main", "assistant", evil);
    const to = openDb(":memory:"); migrate(to);
    mergeRows(to, (await readBackup(await writeBackup(f.db, "d"))).rows);
    const got = to.prepare("SELECT content FROM tutor_messages ORDER BY id DESC").get() as any;
    expect(got.content).toBe(evil);
    expect(renderMarkdown(got.content)).not.toMatch(/<(img|script)/);
  });

  it("rows that point outside the file are left out, and cannot take over a card of another subject", async () => {
    const f = await file();
    const to = openDb(":memory:"); migrate(to);
    const { rows } = await readBackup(pack(f.text));
    rows.study_sets.length = 0;
    const r = mergeRows(to, rows);
    expect(r.skipped).toBeGreaterThan(5);
    expect(contents(to).cards).toEqual([]);
    const { rows: again } = await readBackup(pack(f.text));
    const mine = createStudySet(f.db, "Mine").id;
    again.cards.forEach((c) => { c.study_set_id = mine; c.front = "taken"; c.updated_at = "2027-01-01T00:00:00Z"; });
    mergeRows(f.db, again);
    expect(contents(f.db).cards.some((c: any) => c.front === "taken")).toBe(false);
  });

  it("a merge that fails half-way leaves the library as it was", async () => {
    const f = await file(); const { rows } = await readBackup(pack(f.text));
    const to = openDb(":memory:"); migrate(to);
    rows.tutor_messages.push({ ...rows.tutor_messages[0], uid: "z", content: null as any });
    expect(() => mergeRows(to, rows)).toThrow();
    expect(contents(to).sets).toEqual([]);
  });

  it("a file from an older schema is brought up to date; a newer one is refused in words", async () => {
    const f = await file();
    const old = f.text.trimEnd().split("\n").map((l, i) => {
      const v = JSON.parse(l);
      if (i === 0) v.schema = 1; else if (Array.isArray(v)) { delete v[1].uid; if (v[0] !== "artifacts") delete v[1].updated_at; }
      return JSON.stringify(v);
    }).join("\n") + "\n";
    const { rows } = await readBackup(pack(old));
    expect(mergeRows(f.db, rows).added).toEqual({}); // the same ids as the migrated library worked out
    for (const k of ["schema", "format"]) await expect(readBackup(pack(f.text.replace(new RegExp(`"${k}":\\d`), `"${k}":99`)))).rejects.toThrow("newer version");
  });
});

describe("a backup can always be read back", () => {
  it("leaves out what does not fit, says so, and keeps the rest", async () => {
    const f = await file();
    saveArtifact(f.db, f.set, "exam", { date: "someday", minutesPerDay: 60, mockMinutes: 60 });
    f.db.exec("UPDATE tutor_messages SET role = 'narrator' WHERE id = 1");
    const left: string[] = [];
    const back = await readBackup(await writeBackup(f.db, "d", (t) => left.push(t)));
    expect(left.sort()).toEqual(["artifacts", "tutor_messages"]);
    expect(back.rows.cards.length).toBeGreaterThan(3);
  });
  it("an exam date that would break the pages is not taken from a file", async () => {
    const bad = await edit("artifacts", (r) => { r.json = '{"date":5}'; });
    const { rows, unusable } = await readBackup(bad);
    expect([rows.artifacts.length, unusable]).toEqual([0, 1]);
    const to = openDb(":memory:");
    mergeRows(to, rows);
    expect(getArtifact(to, rows.study_sets[0].id, "exam")).toBeNull();
  });
});

describe("migrations", () => {
  it("opening an old library sets a copy aside, once", () => {
    const f = tmp();
    oldLibrary(f).db.close();
    openDb(f).close();
    openDb(f).close();
    const dir = path.join(path.dirname(f), "copies");
    const copies = readdirSync(dir).filter((x) => x.startsWith("before-update"));
    expect(copies).toHaveLength(1);
    openDb(f).close();
    expect(readdirSync(dir).filter((x) => x.startsWith("daily"))).toHaveLength(1); // once a day, however often it opens
    const copy = new DatabaseSync(path.join(dir, copies[0]));
    expect([versionOf(copy), copy.prepare("SELECT COUNT(*) AS n FROM reviews").get()!.n]).toEqual([0, 2]);
    copy.close();
    const empty = tmp();
    openDb(empty).close();
    expect(existsSync(path.join(path.dirname(empty), "copies"))).toBe(false);
  });
  it("run once, call for a copy first, and leave old code able to write", () => {
    const o = oldLibrary(tmp());
    const copies: number[] = [];
    migrate(o.db, STEPS, (v) => copies.push(v));
    migrate(o.db, STEPS, (v) => copies.push(v));
    expect(copies).toEqual([0]);
    expect(versionOf(o.db)).toBe(STEPS.length);
    reviewCard(o.db, o.card, "good"); // today's code, which knows nothing of uid
    expect((o.db.prepare("SELECT COUNT(*) AS n FROM reviews WHERE uid IS NULL").get() as any).n).toBe(0);
  });
  it("a step that fails changes nothing, and the next start tries again", () => {
    const o = oldLibrary(tmp());
    const bad = [STEPS[0], (db: any) => { STEPS[1](db); throw new Error("crash"); }];
    expect(() => migrate(o.db, bad)).toThrow("crash");
    expect(versionOf(o.db)).toBe(1);
    expect(o.db.prepare("PRAGMA table_info(reviews)").all().some((c: any) => c.name === "uid")).toBe(false);
    migrate(o.db);
    expect(versionOf(o.db)).toBe(STEPS.length);
  });
  it("an older app refuses a newer library instead of writing to it", () => {
    const o = oldLibrary(); migrate(o.db); o.db.exec(`PRAGMA user_version = ${STEPS.length + 1}`);
    expect(() => migrate(o.db)).toThrow(NewerLibrary);
  });
});
