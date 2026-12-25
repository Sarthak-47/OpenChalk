import { readdirSync, readFileSync, truncateSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { tmp } from "../backup.fixture";
import { keepCopy, keepDaily, libraryCopies, refreshDaily } from "./connect";
import { createStudySet, DamagedLibrary, getDb, goBackTo, listStudySets, openDb } from "./index";

const copiesOf = (file: string) => readdirSync(path.join(path.dirname(file), "copies"));

/** Enough in it that a cut takes real pages away. */
function filled(file: string) {
  const db = openDb(file);
  const set = createStudySet(db, "Circuits");
  const add = db.prepare("INSERT INTO images VALUES (?, ?, 'image/png', randomblob(20000))");
  for (let i = 0; i < 20; i++) add.run(`img${i}`, set.id);
  return db;
}

describe("copies of the library", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    const g = globalThis as { openchalkLibrary?: { db?: { close(): void } } };
    g.openchalkLibrary?.db?.close();
    delete g.openchalkLibrary;
  });

  it("a half-written copy is no copy: it is made again, and never offered", () => {
    const file = tmp();
    filled(file).close();
    const db = openDb(file); // the first copy of today
    const dir = path.join(path.dirname(file), "copies");
    const [whole] = copiesOf(file);
    writeFileSync(path.join(dir, "daily-2026-01-01T00-00-00-000Z-1.db"), readFileSync(path.join(dir, whole)).subarray(0, 9000));
    writeFileSync(path.join(dir, "daily-2026-01-02T00-00-00-000Z-1.db"), "");
    expect(libraryCopies(file).map((c) => [c.name, c.subjects])).toEqual([[whole, 1]]);
    db.close();
  });

  it("keeps the last copy of each day for seven days, and the first of today too", () => {
    const file = tmp();
    const db = filled(file);
    vi.useFakeTimers({ toFake: ["Date"] });
    for (let day = 1; day <= 9; day++)
      for (const hour of ["08", "12", "20"]) {
        vi.setSystemTime(`2026-03-0${day}T${hour}:00:00Z`);
        (hour === "08" ? keepDaily : refreshDaily)(db);
      }
    expect(copiesOf(file).map((f) => f.slice(6, 19))).toEqual(["03", "04", "05", "06", "07", "08"].map((d) => `2026-03-${d}T20`).concat("2026-03-09T08", "2026-03-09T20"));
    db.close();
  });

  it("a damaged library is noticed, left alone, and can be swapped for a copy", () => {
    const file = tmp();
    const first = filled(file);
    keepCopy(first, "daily");
    first.close();
    truncateSync(file, Math.floor(statSync(file).size * 0.6));
    const damaged = readFileSync(file);
    vi.stubEnv("OPENCHALK_DATA_DIR", path.dirname(file));
    expect(() => getDb()).toThrow(DamagedLibrary);
    expect(readFileSync(file).equals(damaged)).toBe(true);
    const [copy] = libraryCopies();
    expect(copy).toMatchObject({ subjects: 1, cards: 0 });
    goBackTo(copy.name);
    expect(listStudySets(getDb()).map((s) => s.title)).toEqual(["Circuits"]);
    const aside = readdirSync(path.dirname(file)).find((f) => /^set-aside-.*\.db$/.test(f))!;
    expect(readFileSync(path.join(path.dirname(file), aside)).equals(damaged)).toBe(true);
    expect(() => goBackTo("../openchalk.db")).toThrow(/no longer there/);
    expect(listStudySets(getDb())).toHaveLength(1);
  });

  it("going back from a healthy library sets its own copy aside first", () => {
    const file = tmp();
    const db = filled(file);
    keepCopy(db, "daily");
    db.close();
    vi.stubEnv("OPENCHALK_DATA_DIR", path.dirname(file));
    createStudySet(getDb(), "Later");
    goBackTo(libraryCopies()[0].name);
    expect(listStudySets(getDb())).toHaveLength(1);
    expect(libraryCopies().find((c) => c.name.startsWith("before-restore"))).toMatchObject({ subjects: 2 });
  });
});
