import { describe, expect, it } from "vitest";
import { listCards } from "./cards";
import { allChunks, getStudySet, openDb } from "./db";
import { createDemoSet, DEMO_TITLE } from "./demo";
import { retrieve } from "./rag";

describe("demo set", () => {
  it("creates a set with searchable notes and cards ready to review", () => {
    const db = openDb(":memory:");
    const id = createDemoSet(db);
    expect(getStudySet(db, id)?.title).toBe(DEMO_TITLE);
    expect(allChunks(db, id).length).toBeGreaterThan(1);
    expect(listCards(db, id, "active")).toHaveLength(7);
    expect(retrieve(db, id, "Thevenin resistance", 3).text).toContain("R_th");
  });
});
