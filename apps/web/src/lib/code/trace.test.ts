import { beforeAll, describe, expect, it } from "vitest";
import { problemById } from "./problems";
import { startPython } from "./python.fixture";
import { callTree, chains } from "./layout";
import { caption, letters, moving, pointers, shapeOf, stateAt, viewsOf, type Trace } from "./trace";

let py: Awaited<ReturnType<typeof startPython>>;
beforeAll(async () => {
  py = await startPython();
}, 60_000);

const solve = (id: string, test = 0) => {
  const p = problemById(id)!;
  const t = py<Trace>({ job: "trace", code: p.solution, spec: p.spec, test: p.tests[test] });
  return { t, code: p.solution, views: viewsOf(t) };
};
const said = ({ t, code, views }: { t: Trace; code: string; views: ReturnType<typeof viewsOf> }) =>
  views.map((v) => {
    const { sum, says } = caption(t, v, code);
    return [sum && `${sum.q} | ${sum.w ?? ""} | ${sum.r}`, ...says].filter(Boolean).join(" / ");
  });
const free = (code: string, input = "") => {
  const t = py<Trace>({ job: "trace", code, input });
  return { t, code, views: viewsOf(t) };
};

describe("a run, step by step", () => {
  it("says what each line of a binary search works out", () => {
    const r = solve("binary-search");
    expect(said(r)).toEqual([
      "search is called with a = [1, 3, 5, 7, 9, 11], x = 7.",
      "lo = 0 / hi = 5",
      "lo <= hi | 0 <= 5 | True",
      "(lo + hi) // 2 | (0 + 5) // 2 | 2",
      "a[mid] == x | 5 == 7 | False",
      "a[mid] < x | 5 < 7 | True",
      "mid + 1 | 2 + 1 | 3",
      "lo <= hi | 3 <= 5 | True",
      "(lo + hi) // 2 | (3 + 5) // 2 | 4",
      "a[mid] == x | 9 == 7 | False",
      "a[mid] < x | 9 < 7 | False",
      "mid - 1 | 4 - 1 | 3",
      "lo <= hi | 3 <= 3 | True",
      "(lo + hi) // 2 | (3 + 3) // 2 | 3",
      "a[mid] == x | 7 == 7 | True",
      "search gives back 3.",
    ]);
    const v = r.views[3], f = stateAt(r.t, v.at).frames.at(-1)!;
    expect(pointers(f, r.t.at!["1"].a[0], 6)).toEqual([{ name: "mid", at: 2 }, { name: "lo", at: 0 }, { name: "hi", at: 5 }]);
  });

  it("sees swaps, items that come and go, and arrows that turn", () => {
    expect(said(solve("reverse-array")).filter((s) => s.includes("trade"))).toEqual(["a[0] and a[4] trade places", "a[1] and a[3] trade places"]);
    const b = said(solve("brackets"));
    expect(b).toContain("stack gets '{' at the end");
    expect(b).toContain("'[' comes off the end of stack");
    expect(said(solve("reverse-list")).some((s) => /^Node\(2\)\.next = Node\(1\)/.test(s))).toBe(true);
  });

  it("knows which picture a value needs", () => {
    const kinds = (id: string, name: string) => {
      const { t, views } = solve(id);
      const s = stateAt(t, views[1].at);
      return shapeOf(s.frames.at(-1)!.v.find(([n]) => n === name)![1] as number, s.heap);
    };
    expect(kinds("bfs", "graph")).toBe("graph");
    expect(kinds("dijkstra", "graph")).toBe("graph");
    expect(kinds("islands", "grid")).toBe("grid");
    expect(kinds("reverse-list", "head")).toBe("chain");
    expect(kinds("tree-height", "root")).toBe("tree");
    expect(letters(["str", "'abc'"])).toEqual(["a", "b", "c"]);
  });

  it("points at the place that is read, which a[i - 1] is not at i", () => {
    const { t, views } = solve("lcs");
    const at = Object.values(t.at!)[0];
    expect([at.a[0], at.b[0], at.t]).toEqual([["i-1"], ["j-1"], [["i"], ["j"]]]);
    const f = stateAt(t, views.at(-2)!.at).frames.at(-1)!;
    const i = Number((f.v.find(([n]) => n === "i")![1] as [string, string])[1]);
    expect(pointers(f, at.a[0], 6)).toEqual([{ name: "i-1", at: i - 1 }]);
    expect([...moving(t, f.id)].sort()).toEqual(expect.arrayContaining(["i", "j"]));
    expect(Object.values(free("a = [2, 1]\nfor i in range(1):\n    a[i], a[i + 1] = a[i + 1], a[i]\n").t.at!)[0].a[0]).toEqual(["i"]);
  });

  it("draws the calls that matter, with names a student can read", () => {
    const quick = callTree(solve("quick-sort").t)!;
    expect(quick.dots[0].text).toMatch(/^quick_sort 0/);
    expect(quick.dots.slice(1).every((d) => /^-?\d+, -?\d+$/.test(d.text))).toBe(true);
    const walk = callTree(solve("inorder").t)!;
    expect(walk.dots[0].text).toContain("Node(4)");
    expect(solve("bst-insert").t.calls.some((c) => c.n === "__init__")).toBe(false);
    expect(callTree(solve("binary-search").t)).toBe(null);
    const list = solve("merge-lists");
    const places = list.views.map((v) => new Map(chains(list.t, v.at).dots.map((d) => [d.id, `${d.x},${d.y}`])));
    for (let i = 1; i < places.length; i++) for (const [id, p] of places[i - 1]) if (places[i].has(id)) expect(places[i].get(id)).toBe(p);
  });

  it("shows loops that end, printing, recursion and errors", () => {
    const s = said(free("for i in range(2):\n    print(i)\nx = [y * y for y in range(50)]\nprint(x[60])\n"));
    expect(s).toContain("i = 0");
    expect(s).toContain("i: 0 → 1");
    expect(s).toContain("Nothing is left, so the loop ends.");
    expect(s).toContain("Prints 1");
    expect(s.at(-1)).toBe("IndexError: list index out of range");
    expect(s.length).toBe(8);
    const f = free("def f(n):\n    if n < 2:\n        return n\n    return f(n - 1) + f(n - 2)\nprint(f(3))\n");
    expect(f.t.calls.map((c) => [c.a[0][1], c.p, c.r])).toEqual([["3", 0, "2"], ["2", 1, "1"], ["1", 2, "1"], ["0", 2, "0"], ["1", 1, "1"]]);
    expect(said(f)).toContain("f starts with n = 2");
  });

  it("explains mistakes, and keeps the browser out of reach", () => {
    const e = (code: string) => py<Trace>({ job: "run", code }).error!;
    expect(e("if 1\n    pass").help).toContain("colon");
    expect(e("x = (1,\ny = 2").help).toContain("never closed");
    expect(e("import js").text).toContain("No module named 'js'");
    expect(e("from pyodide.code import run_js").text).toContain("No module named");
    expect(e("import pandas").help).toContain("Other packages are not");
    expect(e("import numpy as np\nnp.ones((2, 3)) @ np.ones((2, 3))").help).toContain("shapes do not fit");
    expect(e("import numpy as np\nnp.ones(3) + np.ones(2)").help).toContain("do not go together");
    expect(e("import numpy as np\nif np.ones(3) > 0:\n    pass").help).toContain(".any()");
  });

  it("draws numpy arrays as rows and tables, and says their shape", () => {
    const code = "import numpy as np\nA = np.array([[1.0, 2.0], [3.0, 4.0]])\nw = np.array([0.5, 1 / 3])\np = A @ w\nA[1, 0] = 9\ns = w[0] * 2\nbig = np.zeros((40, 50))\nt = np.zeros((2, 2, 2))\n";
    const r = free(code);
    expect(r.t.error).toBeUndefined();
    const s = stateAt(r.t, r.views.at(-1)!.at);
    const of = (name: string) => s.frames.at(-1)!.v.find(([n]) => n === name)![1];
    const o = (name: string) => s.heap.get(of(name) as number)!;
    expect(shapeOf(of("A") as number, s.heap)).toBe("grid");
    expect(o("A")).toMatchObject({ s: "(2, 2)" });
    expect(o("w")).toMatchObject({ k: "list", s: "(2,)", i: [["float", "0.5"], ["float", "0.3333"]] });
    expect(of("s")).toEqual(["float", "1.0"]);
    expect(o("big")).toMatchObject({ k: "other", i: "array of shape (40, 50), from 0.0 to 0.0" });
    expect(o("t")).toMatchObject({ k: "other", i: "array of shape (2, 2, 2), from 0.0 to 0.0" });
    const lines = said(r);
    expect(lines.join("\n")).toContain("A @ w | (2, 2) @ (2,) | (2,) / p = [1.167, 2.833]");
    expect(lines.join("\n")).toContain("A[1][0]: 3 → 9");
    // Another table with the same place in memory is not this one: rows keep their numbers through a change.
    expect(r.t.cut).toBeUndefined();
  });

  it("takes i for a place in a[i:i + k], and k for a length", () => {
    const r = free("def f(a, k):\n    for i in range(len(a) - k + 1):\n        s = sum(a[i:i + k])\n    return s\nf([1, 2, 3], 2)\n");
    expect(r.t.at!["1"].a[0]).toEqual(["i"]);
  });

  it("never works out a line of numpy twice when that would change something", () => {
    const r = free("import numpy as np\na = np.zeros(3)\nb = a\nfor i in range(3):\n    a[i] += i\nprint(a.sum(), b is a)\n");
    expect(r.t.out.trim()).toBe("3.0 True");
  });
});
