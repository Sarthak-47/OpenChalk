import { readFileSync } from "node:fs";
import { decompress } from "fzstd";
import JSZip from "jszip";
import { expect, it } from "vitest";
import * as app from "./file";
import * as website from "./file.web";
import { collection, readable } from "./read";

const inside = async (pack: string, file: string) => (await JSZip.loadAsync(readFileSync(new URL(`./fixtures/${pack}.apkg`, import.meta.url)))).file(file)!.async("uint8array");

it.each([["the app", app], ["the website", website]])("%s opens both of Anki's formats, and makes files of its own", async (_, files) => {
  const count = (b: Uint8Array, table: string) => files.readInside(b, (db) => db.prepare(`SELECT count(*) n FROM ${table}`).all()[0].n);
  const whole = (b: Uint8Array) => files.readInside(b, collection);
  const now = await whole(readable(decompress(await inside("new", "collection.anki21b")))), old = await whole(await inside("old", "collection.anki21"));
  expect(now.rows).toHaveLength(10);
  expect(now.rows.map((r) => r.flds)).toEqual(old.rows.map((r) => r.flds));
  for (const [id, t] of old.types) expect(now.types.get(id), t.fields.join()).toEqual(t);
  for (const r of now.rows) expect(now.decks.get(String(r.did))).toBe(old.decks.get(String(r.did)));
  const made = await files.makeInside((db) => {
    db.exec("CREATE TABLE t (a)");
    db.prepare("INSERT INTO t VALUES (?)").run("x");
  });
  expect(await count(made, "t")).toBe(1);
});
