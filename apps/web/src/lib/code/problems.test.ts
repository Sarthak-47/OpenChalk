import { beforeAll, describe, expect, it } from "vitest";
import { fitCost } from "./growth";
import { PROBLEMS, TOPICS } from "./problems";
import { startPython } from "./python.fixture";
import { tablesOf, type SqlResult, type SqlSteps } from "./sql";

type Results = { results: { ok: boolean; got?: string; note?: string; error?: { text: string } }[] };
let py: Awaited<ReturnType<typeof startPython>>;
beforeAll(async () => {
  py = await startPython();
}, 60_000);

describe("practice problems", () => {
  it("have names of their own, and every topic has some", () => {
    expect(new Set(PROBLEMS.map((p) => p.id)).size).toBe(PROBLEMS.length);
    for (const t of TOPICS) expect(PROBLEMS.filter((p) => p.topic === t).length, t).toBeGreaterThan(3);
  });

  it.each(PROBLEMS.filter((p) => !p.sql).map((p) => [p.id, p] as const))("%s: the solution passes, the starting code does not, and the cost is as said", (_, p) => {
    const job = { job: "test", spec: p.spec, tests: p.tests };
    const solved = py<Results>({ ...job, code: p.solution }).results;
    expect(solved.map((r, i) => (r.ok ? "ok" : JSON.stringify({ test: p.tests[i], ...r })))).toEqual(p.tests.map(() => "ok"));
    expect(py<Results>({ ...job, code: p.start }).results.every((r) => r.ok)).toBe(false);
    expect(p.hints).toHaveLength(3);
    if (!p.make) return;
    const { points, error } = py<{ points: [number, number][]; error?: unknown }>({ job: "grow", code: p.solution, spec: p.spec, make: p.make, sizes: p.sizes ?? [16, 32, 64, 128, 256], most: 4e6 });
    expect(error).toBeUndefined();
    if (p.cost !== "2ⁿ") expect([p.cost, points], JSON.stringify(points)).toEqual([fitCost(points), points]);
    else expect(points.at(-1)![1] / points.at(-2)![1]).toBeGreaterThan(1.8);
  });

  it.each(PROBLEMS.filter((p) => p.sql).map((p) => [p.id, p, p.sql!] as const))("%s: the query passes on every set, the starting one does not, and each step can be shown", (_, p, task) => {
    const job = { job: "sql-test", sets: task.sets.map((s, i) => ({ tables: tablesOf(task, i), out: s.out })), cols: task.cols, ordered: !!task.ordered };
    for (const s of task.sets) {
      expect(s.rows).toHaveLength(task.tables.length);
      expect(s.rows.every((rows, i) => rows.every((r) => r.length === task.tables[i].cols.length))).toBe(true);
    }
    expect(py<{ results: SqlResult[] }>({ ...job, code: p.solution }).results.map((r) => (r.ok && !r.warn ? "ok" : JSON.stringify(r)))).toEqual(task.sets.map(() => "ok"));
    expect(py<{ results: SqlResult[] }>({ ...job, code: p.start }).results.every((r) => r.ok)).toBe(false);
    expect(p.hints).toHaveLength(3);
    const { steps } = py<SqlSteps>({ job: "sql-steps", code: p.solution, tables: tablesOf(task, 0) });
    expect(steps.length).toBeGreaterThan(2);
    expect(steps.at(-1)!.title).not.toBe("Result");
  });
});
