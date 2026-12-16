import { describe, expect, it } from "vitest";
import { createStudySet, listStudySets, openDb } from "./index";

describe("local database", () => {
  it("creates and lists study sets", () => {
    const db = openDb(":memory:");
    createStudySet(db, "Thermodynamics", "Mechanical");
    createStudySet(db, "Network Theory", "Electrical");
    const sets = listStudySets(db);
    expect(sets.map((s) => s.title)).toEqual(["Network Theory", "Thermodynamics"]);
  });
});
