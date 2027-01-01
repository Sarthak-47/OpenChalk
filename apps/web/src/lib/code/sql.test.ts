import { beforeAll, describe, expect, it } from "vitest";
import { helpMessages } from "./help";
import { problemById } from "./problems";
import { startPython } from "./python.fixture";
import { isSql, sqlStory, type SqlResult, type SqlRun, type SqlSteps, type SqlTable } from "./sql";

let py: Awaited<ReturnType<typeof startPython>>;
beforeAll(async () => {
  py = await startPython();
}, 60_000);

const tables: SqlTable[] = [
  { name: "dept", cols: ["id INTEGER PRIMARY KEY", "name TEXT"], rows: [[1, "CSE"], [2, "ECE"], [3, "Civil"]] },
  { name: "emp", cols: ["id INTEGER PRIMARY KEY", "name TEXT", "dept INTEGER", "pay INTEGER"], rows: [[1, "Asha", 1, 90], [2, "Ravi", 1, 70], [3, "Meera", 2, 80], [4, "John", 2, 60], [5, "Zoya", null, 50]] },
];
const steps = (code: string) => py<SqlSteps>({ job: "sql-steps", code, tables });
const titles = (code: string) => steps(code).steps.map((s) => (s.over ? `${s.over}.` : "") + s.title);
const test = (code: string, out: (string | number | null)[][], more: object = {}) => py<{ results: SqlResult[] }>({ job: "sql-test", code, sets: [{ tables, out }], cols: ["name"], ordered: false, ...more }).results[0];

describe("a query in steps", () => {
  it("goes in the order a database works, not the one it is written in", () => {
    const { steps: s } = steps(`SELECT d.name AS team, AVG(pay) AS mean
FROM emp e
JOIN dept d ON d.id = e.dept
WHERE pay > 60
GROUP BY team
HAVING COUNT(*) > 1
ORDER BY mean DESC
LIMIT 1`);
    expect(s.map((x) => x.title)).toEqual(["FROM", "JOIN", "WHERE", "GROUP BY", "HAVING", "SELECT", "ORDER BY", "LIMIT"]);
    expect(s.map((x) => x.lines)).toEqual([[2, 2], [3, 3], [4, 4], [5, 5], [6, 6], [1, 1], [7, 7], [8, 8]]);
    expect(s[1].n).toBe(4);
    expect(s[2].keep).toEqual([true, true, true, false]);
    expect(s[3].groups).toEqual([1, 1, 2]);
    expect(s[4]).toMatchObject({ rows: [["CSE", 2], ["ECE", 1]], keep: [true, false] });
    expect(s.at(-1)!.rows).toEqual([["CSE", 80]]);
  });

  it("shows what NULL does", () => {
    expect(steps("SELECT name FROM emp WHERE dept <> 1").steps[1].say).toContain("1 row the answer is NULL");
    const left = steps("SELECT d.name, e.name FROM dept d LEFT JOIN emp e ON e.dept = d.id").steps[1];
    expect(left.rows).toContainEqual([3, "Civil", null, null, null, null]);
  });

  it("follows WITH, UNION, windows and queries in brackets", () => {
    expect(titles("WITH rich AS (SELECT * FROM emp WHERE pay > 60) SELECT name FROM rich ORDER BY name")).toEqual(["rich.FROM", "rich.WHERE", "rich.SELECT", "WITH rich", "FROM", "SELECT", "ORDER BY"]);
    expect(titles("SELECT name FROM emp UNION SELECT name FROM dept ORDER BY 1")).toEqual(["Query 1", "Query 2", "UNION", "ORDER BY"]);
    expect(titles("SELECT name, RANK() OVER (ORDER BY pay DESC) FROM emp")).toEqual(["FROM", "OVER", "SELECT"]);
    const over = steps("SELECT name, SUM(pay) OVER w FROM emp WHERE dept IS NOT NULL WINDOW w AS (PARTITION BY dept ORDER BY pay)").steps[2];
    expect(over).toMatchObject({ title: "OVER", groups: [1, 1, 2, 2], say: "Each row will look at the rows with the same dept, in order of pay." });
    expect(over.rows.map((r) => r[1])).toEqual(["Ravi", "Asha", "John", "Meera"]);
    expect(titles("SELECT MAX(pay) FROM emp WHERE pay < (SELECT MAX(pay) FROM emp)")).toEqual(["FROM", "WHERE", "One group", "SELECT"]);
    expect(titles("WITH RECURSIVE n(x) AS (SELECT 1 UNION ALL SELECT x + 1 FROM n WHERE x < 5) SELECT x FROM n")).toEqual(["WITH n", "FROM", "SELECT"]);
  });

  it("is not misled by words in strings and comments", () => {
    const { steps: s } = steps("SELECT name, ' from where; ' AS x -- GROUP BY name\nFROM emp /* HAVING */ WHERE name <> 'ORDER BY';");
    expect(s.map((x) => x.title)).toEqual(["FROM", "WHERE", "SELECT"]);
  });

  it("always ends with the real result", () => {
    for (const q of ["SELECT 1 + 1", "VALUES (1), (2)", "SELECT * FROM emp NATURAL JOIN dept", "SELECT DISTINCT dept FROM emp ORDER BY dept DESC LIMIT 2 OFFSET 1", "SELECT (SELECT name FROM dept WHERE id = e.dept) FROM emp e", "SELECT count(*) FILTER (WHERE pay > 60) FROM emp", "SELECT dept, pay FROM emp GROUP BY 1, 2 HAVING pay > 60"]) {
      const s = steps(q).steps, real = py<SqlRun>({ job: "sql-run", code: `CREATE TABLE dept (id, name); CREATE TABLE emp (id, name, dept, pay); INSERT INTO dept VALUES (1,'CSE'),(2,'ECE'),(3,'Civil'); INSERT INTO emp VALUES (1,'Asha',1,90),(2,'Ravi',1,70),(3,'Meera',2,80),(4,'John',2,60),(5,'Zoya',NULL,50); ${q}` }).results.at(-1)!;
      expect(s.at(-1)!.rows, q).toEqual(real.rows);
    }
  });
});

describe("checking a query", () => {
  it("does not mind the order of rows unless the task does", () => {
    const out = [["Meera"], ["Asha"]], q = "SELECT name FROM emp WHERE pay >= 80";
    expect(test(q, out).ok).toBe(true);
    expect(test(q, out, { ordered: true })).toMatchObject({ ok: false, note: expect.stringContaining("not in the order") });
  });

  it("says what is different", () => {
    expect(test("SELECT name, pay FROM emp", [["Asha"]]).note).toContain("2 columns");
    expect(test("SELECT name FROM emp WHERE id < 3", [["Asha"], ["John"]])).toMatchObject({ extra: [false, true], missing: [false, true] });
    expect(test("SELECT 'Asha' UNION ALL SELECT 'Asha'", [["Asha"]]).note).toContain("too often");
    expect(test("SELECT name, COUNT(*) FROM emp GROUP BY dept", [["Asha", 2], ["Meera", 2], ["Zoya", 1]]).warn).toBe("name");
    expect(test("SELECT d.name, COUNT(*) FROM dept d GROUP BY d.id", [["CSE", 1], ["ECE", 1], ["Civil", 1]]).warn).toBeUndefined();
  });

  it("explains mistakes, and keeps the tables as they are", () => {
    expect(test("SELECT name\nFROM emp\nWHERE COUNT(*) > 1", []).error).toMatchObject({ line: 3, help: expect.stringContaining("HAVING") });
    expect(test("SELECT nme FROM emp", []).error?.text).toBe("No such column: nme");
    expect(test("DELETE FROM emp", []).error?.text).toContain("about reading");
    expect(test("SELECT 1; SELECT 2", []).error?.text).toContain("Only one query");
    expect(test("", []).error?.text).toContain("no query");
  });

  it("stops a query that would never end", () => {
    expect(test("WITH RECURSIVE n(x) AS (SELECT 1 UNION ALL SELECT x + 1 FROM n) SELECT MAX(x) FROM n", []).error?.text).toContain("stopped");
  }, 30_000);
});

describe("a script of one's own", () => {
  it("gives each result and the tables, up to the first mistake", () => {
    const r = py<SqlRun>({ job: "sql-run", code: "CREATE TABLE t (a);\nINSERT INTO t VALUES (1), (2);\nSELECT SUM(a) FROM t;\nSELECT b FROM t;" });
    expect(r).toMatchObject({ ok: false, results: [{ line: 3, rows: [[3]] }], tables: [{ name: "t", n: 2 }], error: { line: 4 } });
  });
  it("can be watched: its last query, on the tables it made", () => {
    const r = py<SqlSteps>({ job: "sql-steps", code: "CREATE TABLE t (a);\nINSERT INTO t VALUES (1), (2);\nSELECT a FROM t WHERE a > 1;" });
    expect(r.steps.map((s) => [s.title, s.lines])).toEqual([["FROM", [3, 3]], ["WHERE", [3, 3]], ["SELECT", [3, 3]]]);
  });
});

describe("what the tutor is told", () => {
  it("speaks of SQL, with the tables", () => {
    const problem = problemById("sql-null")!;
    expect(isSql("sql-null", problem) && isSql("own-sql-1") && !isSql("own-1")).toBe(true);
    const [system, user] = helpMessages({ kind: "wrong", code: "SELECT 1", problem, sql: true }).map((m) => String(m.content));
    expect(system).toContain("SQL");
    expect(system).toContain("Meera | CSE");
    expect(user).toContain("SELECT 1");
  });
  it("gets the story with the rows that went", () => {
    expect(sqlStory(steps("SELECT name FROM emp WHERE pay > 80").steps)).toContain("Gone: 2 | Ravi");
  });
});
