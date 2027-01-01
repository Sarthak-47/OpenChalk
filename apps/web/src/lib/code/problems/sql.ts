import type { Problem } from "./types";

/** Queries a databases course asks for. The expected rows were worked out with plain loops, not with these solutions. */
export const SQL: Problem[] = [
  {
    id: "sql-filter", title: "Filter and sort", topic: "Databases (SQL)", level: 1,
    ask: "Give the `name` and `cgpa` of every student with a CGPA of **8 or more**. The best comes first, and students with the same CGPA stand in order of name.",
    start: "SELECT \nFROM student\n",
    sql: {
      cols: ["name", "cgpa"], ordered: true,
      tables: [{ name: "student", cols: ["id INTEGER PRIMARY KEY", "name TEXT", "dept TEXT", "cgpa REAL", "city TEXT"] }],
      sets: [
        { rows: [[[1, "Asha", "CSE", 9.1, "Pune"], [2, "Ravi", "ECE", 7.4, "Delhi"], [3, "Meera", "CSE", 8.0, null], [4, "John", "ME", 6.9, "Kochi"], [5, "Zoya", "ECE", 8.6, "Pune"], [6, "Kabir", "CSE", 7.4, "Delhi"]]], out: [["Asha", 9.1], ["Zoya", 8.6], ["Meera", 8.0]] },
        { rows: [[[1, "Nina", "ME", 8.0, null], [2, "Arjun", "ME", 8.0, "Surat"], [3, "Bina", "CE", 7.99, "Surat"], [4, "Omar", "CE", 9.5, null]]], out: [["Omar", 9.5], ["Arjun", 8.0], ["Nina", 8.0]] },
      ],
    },
    hints: ["Which rows are wanted is said in `WHERE`, their order in `ORDER BY`.", "“8 or more” includes 8 itself.", "`ORDER BY` can take two things: the second decides where the first is equal. `DESC` belongs to one of them only."],
    solution: "SELECT name, cgpa\nFROM student\nWHERE cgpa >= 8\nORDER BY cgpa DESC, name\n",
    spec: {}, tests: [], cost: "n",
  },
  {
    id: "sql-null", title: "Nothing is not a value", topic: "Databases (SQL)", level: 1,
    ask: "For some students no city is known: `city` is NULL. Give the `name` of every student who is **not from Delhi**, those without a city included.",
    start: "SELECT name\nFROM student\nWHERE city <> 'Delhi'\n",
    sql: {
      cols: ["name"],
      tables: [{ name: "student", cols: ["id INTEGER PRIMARY KEY", "name TEXT", "dept TEXT", "cgpa REAL", "city TEXT"] }],
      sets: [
        { rows: [[[1, "Asha", "CSE", 9.1, "Pune"], [2, "Ravi", "ECE", 7.4, "Delhi"], [3, "Meera", "CSE", 8.0, null], [4, "John", "ME", 6.9, "Kochi"], [5, "Zoya", "ECE", 8.6, "Pune"], [6, "Kabir", "CSE", 7.4, "Delhi"]]], out: [["Asha"], ["Meera"], ["John"], ["Zoya"]] },
        { rows: [[[1, "Nina", "ME", 8.0, null], [2, "Arjun", "ME", 8.0, "Surat"], [3, "Bina", "CE", 7.99, "Surat"], [4, "Omar", "CE", 9.5, null]]], out: [["Nina"], ["Arjun"], ["Bina"], ["Omar"]] },
      ],
    },
    hints: ["Press **Watch it run** with the query as it stands. What happens to the rows with an empty city?", "A comparison with NULL is neither true nor false, and `WHERE` keeps only what is true.", "NULL has a test of its own: `city IS NULL`. Join it to the first condition with `OR`."],
    solution: "SELECT name\nFROM student\nWHERE city <> 'Delhi' OR city IS NULL\n",
    spec: {}, tests: [], cost: "n",
  },
  {
    id: "sql-count", title: "Count in groups", topic: "Databases (SQL)", level: 1,
    ask: "For each department, give `dept`, how many students it has, and their average CGPA.",
    start: "SELECT dept\nFROM student\n",
    sql: {
      cols: ["dept", "students", "average"],
      tables: [{ name: "student", cols: ["id INTEGER PRIMARY KEY", "name TEXT", "dept TEXT", "cgpa REAL", "city TEXT"] }],
      sets: [
        { rows: [[[1, "Asha", "CSE", 9.1, "Pune"], [2, "Ravi", "ECE", 7.4, "Delhi"], [3, "Meera", "CSE", 8.0, null], [4, "John", "ME", 6.9, "Kochi"], [5, "Zoya", "ECE", 8.6, "Pune"], [6, "Kabir", "CSE", 7.4, "Delhi"]]], out: [["CSE", 3, 8.166666666666666], ["ECE", 2, 8.0], ["ME", 1, 6.9]] },
        { rows: [[[1, "Nina", "ME", 8.0, null], [2, "Arjun", "ME", 8.0, "Surat"], [3, "Bina", "CE", 7.99, "Surat"], [4, "Omar", "CE", 9.5, null]]], out: [["CE", 2, 8.745000000000001], ["ME", 2, 8.0]] },
      ],
    },
    hints: ["The answer has one row for each department, not for each student.", "`GROUP BY dept` puts the rows of one department together.", "`COUNT(*)` counts the rows of a group, `AVG(cgpa)` averages over them."],
    solution: "SELECT dept, COUNT(*) AS students, AVG(cgpa) AS average\nFROM student\nGROUP BY dept\n",
    spec: {}, tests: [], cost: "n",
  },
  {
    id: "sql-join", title: "Who takes what", topic: "Databases (SQL)", level: 1,
    ask: "`takes` only holds numbers and codes. Give the `name` of the student and the `title` of the course for each row in it.",
    start: "SELECT \nFROM takes\n",
    sql: {
      cols: ["name", "title"],
      tables: [{ name: "student", cols: ["id INTEGER PRIMARY KEY", "name TEXT", "dept TEXT", "cgpa REAL", "city TEXT"] }, { name: "course", cols: ["code TEXT PRIMARY KEY", "title TEXT", "dept TEXT", "credits INTEGER"] }, { name: "takes", cols: ["student INTEGER", "course TEXT", "marks INTEGER"] }],
      sets: [
        { rows: [[[1, "Asha", "CSE", 9.1, "Pune"], [2, "Ravi", "ECE", 7.4, "Delhi"], [3, "Meera", "CSE", 8.0, null], [4, "John", "ME", 6.9, "Kochi"], [5, "Zoya", "ECE", 8.6, "Pune"], [6, "Kabir", "CSE", 7.4, "Delhi"]], [["CS301", "Databases", "CSE", 4], ["CS302", "Networks", "CSE", 3], ["EC201", "Signals", "ECE", 4], ["ME101", "Statics", "ME", 3]], [[1, "CS301", 88], [1, "CS302", 91], [2, "EC201", 35], [3, "CS301", 72], [5, "EC201", 81], [5, "CS301", 67], [6, "CS302", 38], [6, "CS301", null]]], out: [["Asha", "Databases"], ["Asha", "Networks"], ["Ravi", "Signals"], ["Meera", "Databases"], ["Zoya", "Signals"], ["Zoya", "Databases"], ["Kabir", "Networks"], ["Kabir", "Databases"]] },
        { rows: [[[1, "Nina", "ME", 8.0, null], [2, "Arjun", "ME", 8.0, "Surat"], [3, "Bina", "CE", 7.99, "Surat"], [4, "Omar", "CE", 9.5, null]], [["A1", "Optics", "PH", 3], ["A2", "Waves", "PH", 4], ["B1", "Thermo", "ME", 3]], [[1, "A1", 40], [1, "A2", 39], [2, "A1", 75], [3, "B1", null], [4, "A1", 12], [4, "A2", 90], [4, "B1", 55]]], out: [["Nina", "Optics"], ["Nina", "Waves"], ["Arjun", "Optics"], ["Bina", "Thermo"], ["Omar", "Optics"], ["Omar", "Waves"], ["Omar", "Thermo"]] },
      ],
    },
    hints: ["The name is in one table and the title in another. `takes` is what links them.", "`JOIN student ON …` puts the right student next to each row. Which two columns have to be equal?", "Join twice: `student.id = takes.student`, then `course.code = takes.course`."],
    solution: "SELECT s.name, c.title\nFROM takes t\nJOIN student s ON s.id = t.student\nJOIN course c ON c.code = t.course\n",
    spec: {}, tests: [], cost: "n",
  },
  {
    id: "sql-sets", title: "In one table but not the other", topic: "Databases (SQL)", level: 1,
    ask: "Give each `city` that has students but is **not** in the table `campus`. Each city once, and leave out missing ones.",
    start: "SELECT city\nFROM student\n",
    sql: {
      cols: ["city"],
      tables: [{ name: "student", cols: ["id INTEGER PRIMARY KEY", "name TEXT", "dept TEXT", "cgpa REAL", "city TEXT"] }, { name: "campus", cols: ["city TEXT PRIMARY KEY"] }],
      sets: [
        { rows: [[[1, "Asha", "CSE", 9.1, "Pune"], [2, "Ravi", "ECE", 7.4, "Delhi"], [3, "Meera", "CSE", 8.0, null], [4, "John", "ME", 6.9, "Kochi"], [5, "Zoya", "ECE", 8.6, "Pune"], [6, "Kabir", "CSE", 7.4, "Delhi"]], [["Delhi"], ["Chennai"]]], out: [["Kochi"], ["Pune"]] },
        { rows: [[[1, "Nina", "ME", 8.0, null], [2, "Arjun", "ME", 8.0, "Surat"], [3, "Bina", "CE", 7.99, "Surat"], [4, "Omar", "CE", 9.5, null]], [["Pune"]]], out: [["Surat"]] },
      ],
    },
    hints: ["Two lists of cities, and you want the first without the second.", "`EXCEPT` stands between two queries. It also leaves each row only once.", "A missing city is NULL. Keep it out with `WHERE city IS NOT NULL` in the first query."],
    solution: "SELECT city\nFROM student\nWHERE city IS NOT NULL\nEXCEPT\nSELECT city\nFROM campus\n",
    spec: {}, tests: [], cost: "n",
  },
  {
    id: "sql-left", title: "Departments with nobody", topic: "Databases (SQL)", level: 2,
    ask: "Give the `name` of **every** department and how many employees it has. A department without employees has 0.",
    start: "SELECT d.name, COUNT(*)\nFROM dept d\nJOIN emp e ON e.dept = d.id\nGROUP BY d.id\n",
    sql: {
      cols: ["name", "employees"],
      tables: [{ name: "dept", cols: ["id INTEGER PRIMARY KEY", "name TEXT"] }, { name: "emp", cols: ["id INTEGER PRIMARY KEY", "name TEXT", "dept INTEGER", "pay INTEGER", "boss INTEGER"] }],
      sets: [
        { rows: [[[1, "Design"], [2, "Testing"], [3, "Research"]], [[1, "Asha", 1, 90, null], [2, "Ravi", 1, 70, 1], [3, "Meera", 2, 80, 1], [4, "John", 2, 85, 3], [5, "Zoya", 1, 90, 3], [6, "Kabir", 2, 60, 4]]], out: [["Design", 3], ["Testing", 3], ["Research", 0]] },
        { rows: [[[1, "Sales"], [2, "Legal"]], [[1, "Ila", 1, 50, null], [2, "Dev", 1, 50, 1], [3, "Tara", null, 75, 1]]], out: [["Sales", 2], ["Legal", 0]] },
      ],
    },
    hints: ["Watch the query as it stands. At which step does the empty department get lost?", "`LEFT JOIN` keeps the rows of the left table that fit none, with NULL beside them.", "`COUNT(*)` counts that row of NULLs as 1. `COUNT(e.id)` only counts where there is an employee."],
    solution: "SELECT d.name, COUNT(e.id) AS employees\nFROM dept d\nLEFT JOIN emp e ON e.dept = d.id\nGROUP BY d.id, d.name\n",
    spec: {}, tests: [], cost: "n",
  },
  {
    id: "sql-having", title: "Popular courses", topic: "Databases (SQL)", level: 2,
    ask: "Give the `title` of each course that **at least 3** students take, and how many do.",
    start: "SELECT c.title\nFROM course c\nJOIN takes t ON t.course = c.code\n",
    sql: {
      cols: ["title", "students"],
      tables: [{ name: "student", cols: ["id INTEGER PRIMARY KEY", "name TEXT", "dept TEXT", "cgpa REAL", "city TEXT"] }, { name: "course", cols: ["code TEXT PRIMARY KEY", "title TEXT", "dept TEXT", "credits INTEGER"] }, { name: "takes", cols: ["student INTEGER", "course TEXT", "marks INTEGER"] }],
      sets: [
        { rows: [[[1, "Asha", "CSE", 9.1, "Pune"], [2, "Ravi", "ECE", 7.4, "Delhi"], [3, "Meera", "CSE", 8.0, null], [4, "John", "ME", 6.9, "Kochi"], [5, "Zoya", "ECE", 8.6, "Pune"], [6, "Kabir", "CSE", 7.4, "Delhi"]], [["CS301", "Databases", "CSE", 4], ["CS302", "Networks", "CSE", 3], ["EC201", "Signals", "ECE", 4], ["ME101", "Statics", "ME", 3]], [[1, "CS301", 88], [1, "CS302", 91], [2, "EC201", 35], [3, "CS301", 72], [5, "EC201", 81], [5, "CS301", 67], [6, "CS302", 38], [6, "CS301", null]]], out: [["Databases", 4]] },
        { rows: [[[1, "Nina", "ME", 8.0, null], [2, "Arjun", "ME", 8.0, "Surat"], [3, "Bina", "CE", 7.99, "Surat"], [4, "Omar", "CE", 9.5, null]], [["A1", "Optics", "PH", 3], ["A2", "Waves", "PH", 4], ["B1", "Thermo", "ME", 3]], [[1, "A1", 40], [1, "A2", 39], [2, "A1", 75], [3, "B1", null], [4, "A1", 12], [4, "A2", 90], [4, "B1", 55]]], out: [["Optics", 3]] },
        { rows: [[[1, "Asha", "CSE", 9.1, "Pune"], [2, "Ravi", "ECE", 7.4, "Delhi"], [3, "Meera", "CSE", 8.0, null], [4, "John", "ME", 6.9, "Kochi"], [5, "Zoya", "ECE", 8.6, "Pune"], [6, "Kabir", "CSE", 7.4, "Delhi"]], [["CS301", "Databases", "CSE", 4], ["CS302", "Networks", "CSE", 3], ["EC201", "Signals", "ECE", 4], ["ME101", "Statics", "ME", 3]], [[1, "CS301", 88], [1, "CS302", 91]]], out: [] },
      ],
    },
    hints: ["Group first, then ask each group how large it is.", "`WHERE` cannot do it: it looks at single rows, before there are groups.", "`HAVING COUNT(*) >= 3` comes after `GROUP BY`."],
    solution: "SELECT c.title, COUNT(*) AS students\nFROM course c\nJOIN takes t ON t.course = c.code\nGROUP BY c.code, c.title\nHAVING COUNT(*) >= 3\n",
    spec: {}, tests: [], cost: "n",
  },
  {
    id: "sql-self", title: "Paid more than the boss", topic: "Databases (SQL)", level: 2,
    ask: "`boss` holds the `id` of another employee in the same table. Give the name of each employee who earns **more** than their boss, and the boss's name.",
    start: "SELECT \nFROM emp\n",
    sql: {
      cols: ["employee", "boss"],
      tables: [{ name: "emp", cols: ["id INTEGER PRIMARY KEY", "name TEXT", "dept INTEGER", "pay INTEGER", "boss INTEGER"] }],
      sets: [
        { rows: [[[1, "Asha", 1, 90, null], [2, "Ravi", 1, 70, 1], [3, "Meera", 2, 80, 1], [4, "John", 2, 85, 3], [5, "Zoya", 1, 90, 3], [6, "Kabir", 2, 60, 4]]], out: [["John", "Meera"], ["Zoya", "Meera"]] },
        { rows: [[[1, "Ila", 1, 50, null], [2, "Dev", 1, 50, 1], [3, "Tara", null, 75, 1]]], out: [["Tara", "Ila"]] },
        { rows: [[[1, "Uma", 1, 10, null], [2, "Vik", 1, 11, 1], [3, "Wes", 1, 12, 2]]], out: [["Vik", "Uma"], ["Wes", "Vik"]] },
      ],
    },
    hints: ["Each row needs another row of the same table beside it.", "A table can be joined with itself, under two short names: `emp e JOIN emp b`.", "Put the boss next to the employee with `ON b.id = e.boss`, then compare `e.pay` and `b.pay`."],
    solution: "SELECT e.name AS employee, b.name AS boss\nFROM emp e\nJOIN emp b ON b.id = e.boss\nWHERE e.pay > b.pay\n",
    spec: {}, tests: [], cost: "n",
  },
  {
    id: "sql-second", title: "Second highest pay", topic: "Databases (SQL)", level: 2,
    ask: "Give the second highest `pay`. If several people earn the most, they still count as **one** amount. If there is no second amount, the answer is NULL.\n\nThis one comes up in nearly every interview.",
    start: "SELECT MAX(pay)\nFROM emp\n",
    sql: {
      cols: ["pay"],
      tables: [{ name: "emp", cols: ["id INTEGER PRIMARY KEY", "name TEXT", "dept INTEGER", "pay INTEGER", "boss INTEGER"] }],
      sets: [
        { rows: [[[1, "Asha", 1, 90, null], [2, "Ravi", 1, 70, 1], [3, "Meera", 2, 80, 1], [4, "John", 2, 85, 3], [5, "Zoya", 1, 90, 3], [6, "Kabir", 2, 60, 4]]], out: [[85]] },
        { rows: [[[1, "Ila", 1, 50, null], [2, "Dev", 1, 50, 1], [3, "Tara", null, 75, 1]]], out: [[50]] },
        { rows: [[[1, "Ila", 1, 50, null], [2, "Dev", 1, 50, 1]]], out: [[null]] },
      ],
    },
    hints: ["The second highest is the highest of those that are left without the highest.", "A query in brackets can stand where a number could: `WHERE pay < (SELECT …)`.", "`MAX` over no rows gives NULL, so the last case needs nothing extra. `LIMIT 1 OFFSET 1` would give no row at all."],
    solution: "SELECT MAX(pay)\nFROM emp\nWHERE pay < (SELECT MAX(pay) FROM emp)\n",
    spec: {}, tests: [], cost: "n",
  },
  {
    id: "sql-above", title: "Better than their department", topic: "Databases (SQL)", level: 2,
    ask: "Give `name` and `dept` of each student whose CGPA is **above the average of their own department**.",
    start: "SELECT name, dept\nFROM student\nWHERE cgpa > (SELECT AVG(cgpa) FROM student)\n",
    sql: {
      cols: ["name", "dept"],
      tables: [{ name: "student", cols: ["id INTEGER PRIMARY KEY", "name TEXT", "dept TEXT", "cgpa REAL", "city TEXT"] }],
      sets: [
        { rows: [[[1, "Asha", "CSE", 9.1, "Pune"], [2, "Ravi", "ECE", 7.4, "Delhi"], [3, "Meera", "CSE", 8.0, null], [4, "John", "ME", 6.9, "Kochi"], [5, "Zoya", "ECE", 8.6, "Pune"], [6, "Kabir", "CSE", 7.4, "Delhi"]]], out: [["Asha", "CSE"], ["Zoya", "ECE"]] },
        { rows: [[[1, "Nina", "ME", 8.0, null], [2, "Arjun", "ME", 8.0, "Surat"], [3, "Bina", "CE", 7.99, "Surat"], [4, "Omar", "CE", 9.5, null]]], out: [["Omar", "CE"]] },
      ],
    },
    hints: ["As it stands, the query compares with the average of everybody. What has to change in the brackets?", "The query in brackets may look at the row outside. Give both a short name to tell them apart.", "Inside: `SELECT AVG(x.cgpa) FROM student x WHERE x.dept = s.dept`."],
    solution: "SELECT s.name, s.dept\nFROM student s\nWHERE s.cgpa > (SELECT AVG(x.cgpa) FROM student x WHERE x.dept = s.dept)\n",
    spec: {}, tests: [], cost: "n",
  },
  {
    id: "sql-none", title: "Students without a course", topic: "Databases (SQL)", level: 2,
    ask: "Give the `name` of each student who takes **no course at all**.",
    start: "SELECT name\nFROM student\n",
    sql: {
      cols: ["name"],
      tables: [{ name: "student", cols: ["id INTEGER PRIMARY KEY", "name TEXT", "dept TEXT", "cgpa REAL", "city TEXT"] }, { name: "course", cols: ["code TEXT PRIMARY KEY", "title TEXT", "dept TEXT", "credits INTEGER"] }, { name: "takes", cols: ["student INTEGER", "course TEXT", "marks INTEGER"] }],
      sets: [
        { rows: [[[1, "Asha", "CSE", 9.1, "Pune"], [2, "Ravi", "ECE", 7.4, "Delhi"], [3, "Meera", "CSE", 8.0, null], [4, "John", "ME", 6.9, "Kochi"], [5, "Zoya", "ECE", 8.6, "Pune"], [6, "Kabir", "CSE", 7.4, "Delhi"]], [["CS301", "Databases", "CSE", 4], ["CS302", "Networks", "CSE", 3], ["EC201", "Signals", "ECE", 4], ["ME101", "Statics", "ME", 3]], [[1, "CS301", 88], [1, "CS302", 91], [2, "EC201", 35], [3, "CS301", 72], [5, "EC201", 81], [5, "CS301", 67], [6, "CS302", 38], [6, "CS301", null]]], out: [["John"]] },
        { rows: [[[1, "Nina", "ME", 8.0, null], [2, "Arjun", "ME", 8.0, "Surat"], [3, "Bina", "CE", 7.99, "Surat"], [4, "Omar", "CE", 9.5, null]], [["A1", "Optics", "PH", 3], ["A2", "Waves", "PH", 4], ["B1", "Thermo", "ME", 3]], [[null, "A1", 50], [2, "A1", 75]]], out: [["Nina"], ["Bina"], ["Omar"]] },
      ],
    },
    hints: ["You are looking for something that is not there. Three ways lead to it: `NOT EXISTS`, `NOT IN`, or `LEFT JOIN` with a test for NULL.", "`NOT IN` gives nothing at all as soon as its list holds one NULL. Can `takes.student` be NULL here?", "`WHERE NOT EXISTS (SELECT 1 FROM takes t WHERE t.student = s.id)` has no such trap."],
    solution: "SELECT s.name\nFROM student s\nWHERE NOT EXISTS (SELECT 1 FROM takes t WHERE t.student = s.id)\n",
    spec: {}, tests: [], cost: "n",
  },
  {
    id: "sql-case", title: "Passed and failed, side by side", topic: "Databases (SQL)", level: 2,
    ask: "40 marks are a pass. For each course that somebody takes, give its code, how many **passed** and how many **failed**. Marks that are still missing (NULL) count as neither.",
    start: "SELECT course\nFROM takes\nGROUP BY course\n",
    sql: {
      cols: ["course", "passed", "failed"],
      tables: [{ name: "student", cols: ["id INTEGER PRIMARY KEY", "name TEXT", "dept TEXT", "cgpa REAL", "city TEXT"] }, { name: "course", cols: ["code TEXT PRIMARY KEY", "title TEXT", "dept TEXT", "credits INTEGER"] }, { name: "takes", cols: ["student INTEGER", "course TEXT", "marks INTEGER"] }],
      sets: [
        { rows: [[[1, "Asha", "CSE", 9.1, "Pune"], [2, "Ravi", "ECE", 7.4, "Delhi"], [3, "Meera", "CSE", 8.0, null], [4, "John", "ME", 6.9, "Kochi"], [5, "Zoya", "ECE", 8.6, "Pune"], [6, "Kabir", "CSE", 7.4, "Delhi"]], [["CS301", "Databases", "CSE", 4], ["CS302", "Networks", "CSE", 3], ["EC201", "Signals", "ECE", 4], ["ME101", "Statics", "ME", 3]], [[1, "CS301", 88], [1, "CS302", 91], [2, "EC201", 35], [3, "CS301", 72], [5, "EC201", 81], [5, "CS301", 67], [6, "CS302", 38], [6, "CS301", null]]], out: [["CS301", 3, 0], ["CS302", 1, 1], ["EC201", 1, 1]] },
        { rows: [[[1, "Nina", "ME", 8.0, null], [2, "Arjun", "ME", 8.0, "Surat"], [3, "Bina", "CE", 7.99, "Surat"], [4, "Omar", "CE", 9.5, null]], [["A1", "Optics", "PH", 3], ["A2", "Waves", "PH", 4], ["B1", "Thermo", "ME", 3]], [[1, "A1", 40], [1, "A2", 39], [2, "A1", 75], [3, "B1", null], [4, "A1", 12], [4, "A2", 90], [4, "B1", 55]]], out: [["A1", 2, 1], ["A2", 1, 1], ["B1", 1, 0]] },
      ],
    },
    hints: ["Both numbers come from the same group, so `WHERE` cannot pick the rows.", "`CASE WHEN marks >= 40 THEN 1 ELSE 0 END` turns a row into 1 or 0. What does the sum of those say?", "Do it twice, once with `>= 40` and once with `< 40`. NULL fulfils neither, so it goes to ELSE."],
    solution: "SELECT course,\n       SUM(CASE WHEN marks >= 40 THEN 1 ELSE 0 END) AS passed,\n       SUM(CASE WHEN marks < 40 THEN 1 ELSE 0 END) AS failed\nFROM takes\nGROUP BY course\n",
    spec: {}, tests: [], cost: "n",
  },
  {
    id: "sql-top", title: "The best paid in each department", topic: "Databases (SQL)", level: 3,
    ask: "For each department, give its name, and the name and pay of whoever earns the most there. If several share the top, give them **all**.",
    start: "SELECT d.name, e.name, MAX(e.pay)\nFROM dept d\nJOIN emp e ON e.dept = d.id\nGROUP BY d.id\n",
    sql: {
      cols: ["dept", "name", "pay"],
      tables: [{ name: "dept", cols: ["id INTEGER PRIMARY KEY", "name TEXT"] }, { name: "emp", cols: ["id INTEGER PRIMARY KEY", "name TEXT", "dept INTEGER", "pay INTEGER", "boss INTEGER"] }],
      sets: [
        { rows: [[[1, "Design"], [2, "Testing"], [3, "Research"]], [[1, "Asha", 1, 90, null], [2, "Ravi", 1, 70, 1], [3, "Meera", 2, 80, 1], [4, "John", 2, 85, 3], [5, "Zoya", 1, 90, 3], [6, "Kabir", 2, 60, 4]]], out: [["Design", "Asha", 90], ["Design", "Zoya", 90], ["Testing", "John", 85]] },
        { rows: [[[1, "Sales"], [2, "Legal"]], [[1, "Ila", 1, 50, null], [2, "Dev", 1, 50, 1], [3, "Tara", null, 75, 1]]], out: [["Sales", "Ila", 50], ["Sales", "Dev", 50]] },
      ],
    },
    hints: ["As it stands there is one row for each group, so two people at the top cannot both be there. Most databases refuse this query.", "Work out the top pay of each department first, then look for the people who earn it.", "`WHERE e.pay = (SELECT MAX(x.pay) FROM emp x WHERE x.dept = e.dept)` needs no `GROUP BY` outside."],
    solution: "SELECT d.name AS dept, e.name, e.pay\nFROM emp e\nJOIN dept d ON d.id = e.dept\nWHERE e.pay = (SELECT MAX(x.pay) FROM emp x WHERE x.dept = e.dept)\n",
    spec: {}, tests: [], cost: "n",
  },
  {
    id: "sql-division", title: "Students who take them all", topic: "Databases (SQL)", level: 3,
    ask: "Give the `name` of each student who takes **every** course with 4 or more credits.\n\nIn relational algebra this is division, and it is a regular in exams.",
    start: "SELECT s.name\nFROM student s\n",
    sql: {
      cols: ["name"],
      tables: [{ name: "student", cols: ["id INTEGER PRIMARY KEY", "name TEXT", "dept TEXT", "cgpa REAL", "city TEXT"] }, { name: "course", cols: ["code TEXT PRIMARY KEY", "title TEXT", "dept TEXT", "credits INTEGER"] }, { name: "takes", cols: ["student INTEGER", "course TEXT", "marks INTEGER"] }],
      sets: [
        { rows: [[[1, "Asha", "CSE", 9.1, "Pune"], [2, "Ravi", "ECE", 7.4, "Delhi"], [3, "Meera", "CSE", 8.0, null], [4, "John", "ME", 6.9, "Kochi"], [5, "Zoya", "ECE", 8.6, "Pune"], [6, "Kabir", "CSE", 7.4, "Delhi"]], [["CS301", "Databases", "CSE", 4], ["CS302", "Networks", "CSE", 3], ["EC201", "Signals", "ECE", 4], ["ME101", "Statics", "ME", 3]], [[1, "CS301", 88], [1, "CS302", 91], [2, "EC201", 35], [3, "CS301", 72], [5, "EC201", 81], [5, "CS301", 67], [6, "CS302", 38], [6, "CS301", null]]], out: [["Zoya"]] },
        { rows: [[[1, "Nina", "ME", 8.0, null], [2, "Arjun", "ME", 8.0, "Surat"], [3, "Bina", "CE", 7.99, "Surat"], [4, "Omar", "CE", 9.5, null]], [["A1", "Optics", "PH", 3], ["A2", "Waves", "PH", 4], ["B1", "Thermo", "ME", 3]], [[1, "A1", 40], [1, "A2", 39], [2, "A1", 75], [3, "B1", null], [4, "A1", 12], [4, "A2", 90], [4, "B1", 55]]], out: [["Nina"], ["Omar"]] },
        { rows: [[[1, "Asha", "CSE", 9.1, "Pune"], [2, "Ravi", "ECE", 7.4, "Delhi"], [3, "Meera", "CSE", 8.0, null]], [["CS301", "Databases", "CSE", 4], ["CS302", "Networks", "CSE", 3], ["EC201", "Signals", "ECE", 4], ["ME101", "Statics", "ME", 3]], [[1, "CS301", 50], [1, "CS302", 60], [2, "CS301", 70], [2, "EC201", 80]]], out: [["Ravi"]] },
      ],
    },
    hints: ["Turn it round: there is no such course that the student does **not** take.", "Or count: how many of those courses does the student take, and how many are there?", "Counting: join `takes` and `course`, keep `credits >= 4`, group by student, and compare `COUNT(*)` with `(SELECT COUNT(*) FROM course WHERE credits >= 4)`."],
    solution: "SELECT s.name\nFROM student s\nWHERE NOT EXISTS (\n  SELECT 1 FROM course c\n  WHERE c.credits >= 4\n    AND NOT EXISTS (SELECT 1 FROM takes t WHERE t.student = s.id AND t.course = c.code)\n)\n",
    spec: {}, tests: [], cost: "n",
  },
  {
    id: "sql-running", title: "Running total", topic: "Databases (SQL)", level: 3,
    ask: "For each order, give `id`, `customer`, `amount`, and how much this customer has spent **up to and including** it, by day. No customer orders twice on one day.",
    start: "SELECT id, customer, amount\nFROM orders\n",
    sql: {
      cols: ["id", "customer", "amount", "so_far"],
      tables: [{ name: "customer", cols: ["id INTEGER PRIMARY KEY", "name TEXT"] }, { name: "orders", cols: ["id INTEGER PRIMARY KEY", "customer INTEGER", "day TEXT", "amount INTEGER"] }],
      sets: [
        { rows: [[[1, "Anand"], [2, "Bose"], [3, "Chitra"]], [[1, 1, "2026-07-01", 500], [2, 2, "2026-07-01", 120], [3, 1, "2026-07-03", 250], [4, 1, "2026-07-04", 100], [5, 2, "2026-07-09", 900]]], out: [[1, 1, 500, 500], [2, 2, 120, 120], [3, 1, 250, 750], [4, 1, 100, 850], [5, 2, 900, 1020]] },
        { rows: [[[1, "Diya"], [2, "Eshan"]], [[1, 2, "2026-02-28", 10], [2, 2, "2026-03-01", 20], [3, 2, "2026-03-02", 30], [4, 2, "2026-03-04", 40]]], out: [[1, 2, 10, 10], [2, 2, 20, 30], [3, 2, 30, 60], [4, 2, 40, 100]] },
      ],
    },
    hints: ["`GROUP BY` would leave one row for each customer. Here every order stays.", "A window function looks at other rows and keeps this one: `SUM(amount) OVER (…)`.", "In the brackets: `PARTITION BY customer` for whose orders, `ORDER BY day` for up to when."],
    solution: "SELECT id, customer, amount,\n       SUM(amount) OVER (PARTITION BY customer ORDER BY day) AS so_far\nFROM orders\n",
    spec: {}, tests: [], cost: "n",
  },
  {
    id: "sql-rank", title: "Top two amounts in each department", topic: "Databases (SQL)", level: 3,
    ask: "For each department number, give `dept`, `name` and `pay` of everybody who earns one of its **two highest amounts**. People with the same pay share a place. Leave out those without a department.",
    start: "SELECT dept, name, pay\nFROM emp\n",
    sql: {
      cols: ["dept", "name", "pay"],
      tables: [{ name: "emp", cols: ["id INTEGER PRIMARY KEY", "name TEXT", "dept INTEGER", "pay INTEGER", "boss INTEGER"] }],
      sets: [
        { rows: [[[1, "Asha", 1, 90, null], [2, "Ravi", 1, 70, 1], [3, "Meera", 2, 80, 1], [4, "John", 2, 85, 3], [5, "Zoya", 1, 90, 3], [6, "Kabir", 2, 60, 4]]], out: [[1, "Asha", 90], [1, "Ravi", 70], [2, "Meera", 80], [2, "John", 85], [1, "Zoya", 90]] },
        { rows: [[[1, "Ila", 1, 50, null], [2, "Dev", 1, 50, 1], [3, "Tara", null, 75, 1]]], out: [[1, "Ila", 50], [1, "Dev", 50]] },
        { rows: [[[1, "A", 1, 9, null], [2, "B", 1, 9, 1], [3, "C", 1, 8, 1], [4, "D", 1, 7, 1], [5, "E", 2, 5, 1]]], out: [[1, "A", 9], [1, "B", 9], [1, "C", 8], [2, "E", 5]] },
      ],
    },
    hints: ["Number the people of each department by pay, then keep numbers 1 and 2.", "`RANK` skips a number after a tie, `DENSE_RANK` does not. Which one fits “two highest amounts”?", "A window function cannot stand in `WHERE`. Put it in a query of its own (`WITH ranked AS (…)`) and filter outside."],
    solution: "WITH ranked AS (\n  SELECT dept, name, pay,\n         DENSE_RANK() OVER (PARTITION BY dept ORDER BY pay DESC) AS place\n  FROM emp\n  WHERE dept IS NOT NULL\n)\nSELECT dept, name, pay\nFROM ranked\nWHERE place <= 2\n",
    spec: {}, tests: [], cost: "n",
  },
  {
    id: "sql-recursive", title: "Down the chain of command", topic: "Databases (SQL)", level: 3,
    ask: "The head of the company has no boss. Give the `name` of everybody and their **level**: 0 for the head, 1 for those right below, and so on. The chain can be of any length.",
    start: "WITH RECURSIVE chain(id, name, level) AS (\n  SELECT id, name, 0\n  FROM emp\n  WHERE boss IS NULL\n)\nSELECT name, level\nFROM chain\n",
    sql: {
      cols: ["name", "level"],
      tables: [{ name: "emp", cols: ["id INTEGER PRIMARY KEY", "name TEXT", "dept INTEGER", "pay INTEGER", "boss INTEGER"] }],
      sets: [
        { rows: [[[1, "Asha", 1, 90, null], [2, "Ravi", 1, 70, 1], [3, "Meera", 2, 80, 1], [4, "John", 2, 85, 3], [5, "Zoya", 1, 90, 3], [6, "Kabir", 2, 60, 4]]], out: [["Asha", 0], ["Ravi", 1], ["Meera", 1], ["John", 2], ["Zoya", 2], ["Kabir", 3]] },
        { rows: [[[1, "Ila", 1, 50, null], [2, "Dev", 1, 50, 1], [3, "Tara", null, 75, 1]]], out: [["Ila", 0], ["Dev", 1], ["Tara", 1]] },
        { rows: [[[1, "P", 1, 1, null], [2, "Q", 1, 1, 1], [3, "R", 1, 1, 2], [4, "S", 1, 1, 3], [5, "T", 1, 1, 4]]], out: [["P", 0], ["Q", 1], ["R", 2], ["S", 3], ["T", 4]] },
      ],
    },
    hints: ["The start is there already: the head, at level 0. What is missing is the step from one level to the next.", "After `UNION ALL`, a second query may use `chain` itself: it sees the rows that were found last.", "Join `emp e` to `chain c` with `e.boss = c.id`, and give `c.level + 1`."],
    solution: "WITH RECURSIVE chain(id, name, level) AS (\n  SELECT id, name, 0\n  FROM emp\n  WHERE boss IS NULL\n  UNION ALL\n  SELECT e.id, e.name, c.level + 1\n  FROM emp e\n  JOIN chain c ON e.boss = c.id\n)\nSELECT name, level\nFROM chain\n",
    spec: {}, tests: [], cost: "n",
  },
  {
    id: "sql-streak", title: "Longest streak of days", topic: "Databases (SQL)", level: 3,
    ask: "For each customer with orders, give the `name` and the **longest run of days in a row** on which they ordered. No customer orders twice on one day.\n\n`julianday(day)` turns a date into a number, one more for each day.",
    start: "SELECT c.name\nFROM customer c\nJOIN orders o ON o.customer = c.id\n",
    sql: {
      cols: ["name", "days"],
      tables: [{ name: "customer", cols: ["id INTEGER PRIMARY KEY", "name TEXT"] }, { name: "orders", cols: ["id INTEGER PRIMARY KEY", "customer INTEGER", "day TEXT", "amount INTEGER"] }],
      sets: [
        { rows: [[[1, "Anand"], [2, "Bose"], [3, "Chitra"]], [[1, 1, "2026-07-01", 500], [2, 2, "2026-07-01", 120], [3, 1, "2026-07-03", 250], [4, 1, "2026-07-04", 100], [5, 2, "2026-07-09", 900]]], out: [["Anand", 2], ["Bose", 1]] },
        { rows: [[[1, "Diya"], [2, "Eshan"]], [[1, 2, "2026-02-28", 10], [2, 2, "2026-03-01", 20], [3, 2, "2026-03-02", 30], [4, 2, "2026-03-04", 40]]], out: [["Eshan", 3]] },
      ],
    },
    hints: ["Number the orders of a customer by day: 1, 2, 3, … Within a streak, the date and that number both go up by one.", "So the date minus the number stays the same within a streak, and changes at each gap. That makes it something to group by.", "First query: `julianday(day) - ROW_NUMBER() OVER (PARTITION BY customer ORDER BY day)`. Second: count by customer and that number. Third: the largest count of each customer."],
    solution: "WITH marked AS (\n  SELECT customer,\n         julianday(day) - ROW_NUMBER() OVER (PARTITION BY customer ORDER BY day) AS streak\n  FROM orders\n), runs AS (\n  SELECT customer, COUNT(*) AS days\n  FROM marked\n  GROUP BY customer, streak\n)\nSELECT c.name, MAX(r.days) AS days\nFROM runs r\nJOIN customer c ON c.id = r.customer\nGROUP BY c.id, c.name\n",
    spec: {}, tests: [], cost: "n",
  },
];
