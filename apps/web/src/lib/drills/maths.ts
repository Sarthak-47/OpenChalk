import { round, sum, table, type Drill } from "./types";

const course = "Engineering maths";
type Numbers = [number, string][];

/** "+ 3x", "− 2", and nothing in front of the first. */
const plus = (n: number, rest = "", first = false) => `${n < 0 ? "-" : first ? "" : "+"}${Math.abs(n) === 1 && rest ? "" : Math.abs(n)}${rest}`;
const matrix = (m: number[][]) => `\\begin{bmatrix}${m.map((r) => r.join(" & ")).join(" \\\\ ")}\\end{bmatrix}`;
export const det = (m: number[][]): number => (m.length === 1 ? m[0][0] : sum(m[0].map((x, j) => (j % 2 ? -1 : 1) * x * det(m.slice(1).map((r) => r.filter((_, k) => k !== j))))));

const eigen: Drill = {
  id: "eigenvalues",
  course,
  title: "Determinants and eigenvalues",
  about: "2 × 2 and triangular 3 × 3 matrices",
  make(luck, level) {
    if (level === 3) {
      const m = Array.from({ length: 3 }, () => Array.from({ length: 3 }, () => luck.int(-4, 5))), d = det(m), two = m[1][1] * m[2][2] - m[1][2] * m[2][1], mid = m[1][0] * m[2][2] - m[1][2] * m[2][0], low = m[1][0] * m[2][1] - m[1][1] * m[2][0], k = luck.int(2, 3);
      if (!d || Math.abs(d) > 120) return null;
      return {
        question: `Look at this matrix:\n\n$$A = ${matrix(m)}$$`,
        asks: [
          { label: "det A", kind: "number", answer: d, slips: [[m[0][0] * two + m[0][1] * mid + m[0][2] * low, "The signs go + − +."], [-d, "Check the signs: + − + along the first row."]] },
          { label: `det (${k}A)`, kind: "number", answer: k ** 3 * d, slips: [[k * d, `Each of the three rows is multiplied by ${k}, so the factor comes three times.`]] },
          { label: "Sum of the eigenvalues", kind: "number", answer: m[0][0] + m[1][1] + m[2][2] },
          { label: "Product of the eigenvalues", kind: "number", answer: d },
        ],
        idea: "Expand along the first row with the signs + − +. The eigenvalues add up to the trace and multiply to the determinant, so there is no need to find them.",
        steps: [
          { title: "Expand along the first row", explain: `$\\det A = ${m[0][0]} \\cdot (${two}) - (${m[0][1]}) \\cdot (${mid}) + (${m[0][2]}) \\cdot (${low}) = ${d}$.` },
          { title: `Times ${k}`, explain: `$\\det(${k}A) = ${k}^3 \\det A = ${k ** 3 * d}$.` },
          { title: "Eigenvalues", explain: `Sum = trace = $${plus(m[0][0], "", true)}${plus(m[1][1])}${plus(m[2][2])} = ${m[0][0] + m[1][1] + m[2][2]}$. Product = determinant = $${d}$.` },
        ],
      };
    }
    // Built backwards from whole eigenvalues: A = P D P⁻¹ with det P = 1.
    const [x, y] = luck.different(2, level === 1 ? 1 : -5, 7), p = luck.int(1, 2), q = luck.int(level === 1 ? 0 : 1, 2), P = [[1, p], [q, p * q + 1]], inv = [[p * q + 1, -p], [-q, 1]], A = [0, 1].map((i) => [0, 1].map((j) => P[i][0] * x * inv[0][j] + P[i][1] * y * inv[1][j]));
    if (!x || !y || A.flat().some((v) => Math.abs(v) > 30) || x === -y) return null;
    const [small, large] = [Math.min(x, y), Math.max(x, y)], tr = x + y, d = x * y;
    return {
      question: `Look at this matrix:\n\n$$A = ${matrix(A)}$$`,
      asks: [
        { label: "det A", kind: "number", answer: d, slips: [[A[0][0] * A[1][1] + A[0][1] * A[1][0], "Main diagonal minus the other one."]] },
        { label: "Smaller eigenvalue", kind: "number", answer: small, slips: [[-large, "Look at the signs when you solve the equation."], [large, "That is the larger one."]] },
        { label: "Larger eigenvalue", kind: "number", answer: large, slips: [[-small, "Look at the signs when you solve the equation."], [small, "That is the smaller one."]] },
        ...(level === 2 ? [{ label: "Trace of A²", kind: "number" as const, answer: x * x + y * y, slips: [[tr * tr, "The eigenvalues of A² are the squares. Add the squares, do not square the sum."]] as Numbers }] : []),
      ],
      idea: "Solve $\\lambda^2 - (\\text{trace})\\lambda + \\det = 0$. Check: the eigenvalues add up to the trace and multiply to the determinant.",
      steps: [
        { title: "Trace and determinant", explain: `Trace: $${plus(A[0][0], "", true)}${plus(A[1][1])} = ${tr}$. Determinant: $(${A[0][0]})(${A[1][1]}) - (${A[0][1]})(${A[1][0]}) = ${d}$.` },
        { title: "Characteristic equation", explain: `$\\lambda^2${tr ? plus(-tr, "\\lambda") : ""}${plus(d)} = 0$, which is $(\\lambda${plus(-small)})(\\lambda${plus(-large)}) = 0$.` },
        { title: "Eigenvalues", explain: `$\\lambda = ${small}$ and $\\lambda = ${large}$.${level === 2 ? ` Those of $A^2$ are their squares, so its trace is $${small * small} + ${large * large} = ${x * x + y * y}$.` : ""}` },
      ],
    };
  },
};

const bayes: Drill = {
  id: "bayes-theorem",
  course,
  title: "Bayes' theorem",
  about: "How sure is a positive test, or a part from a machine?",
  make(luck, level) {
    if (level < 3) {
      const base = luck.pick([0.5, 1, 2, 4, 5, 10]), hit = luck.pick([80, 85, 90, 95, 98, 99]), wrong = luck.pick([1, 2, 4, 5, 8, 10]), yes = (base * hit) / 1e4, no = ((100 - base) * wrong) / 1e4, p = yes + no, post = yes / p;
      const again = (post * hit) / (post * hit + (1 - post) * wrong);
      return {
        question: `**${base} %** of all chips from a factory are faulty. A test finds **${hit} %** of the faulty ones, but it also rejects **${wrong} %** of the good ones.`,
        asks: [
          { label: "Share of all chips that are rejected", kind: "number", answer: p * 100, decimals: 2, unit: "%", slips: [[yes * 100, "Good chips get rejected as well."]] },
          { label: "Chance that a rejected chip is really faulty", kind: "number", answer: post * 100, decimals: 1, unit: "%", slips: [[hit, "That is the chance that a faulty chip is rejected. It is asked the other way round."], [yes * 100, "Divide by the share of all that are rejected."]] },
          ...(level === 2 ? [{ label: "The same after a second, independent test rejects it too", kind: "number" as const, answer: again * 100, decimals: 1, unit: "%" }] : []),
        ],
        idea: "Imagine 10,000 chips and count. Of all that are rejected, how many are faulty?",
        steps: [
          { title: "Count 10,000 chips", explain: table(["", "Rejected", "Passed"], [[`Faulty (${round(base * 100)})`, round(yes * 1e4, 1), round(base * 100 - yes * 1e4, 1)], [`Good (${round((100 - base) * 100)})`, round(no * 1e4, 1), round((100 - base) * 100 - no * 1e4, 1)]]) },
          { title: "All that are rejected", explain: `$${round(yes * 1e4, 1)} + ${round(no * 1e4, 1)} = ${round(p * 1e4, 1)}$, which is ${round(p * 100)} %.` },
          { title: "How many of them are faulty", explain: `$${round(yes * 1e4, 1)} / ${round(p * 1e4, 1)} = ${round(post * 100)}\\,\\%$.${post < 0.5 ? " That is less than half, because good chips are so many more." : ""}` },
          ...(level === 2 ? [{ title: "A second test", explain: `Now start from ${round(post * 100)} % and do the same again: $\\dfrac{${round(post, 4)} \\cdot ${hit / 100}}{${round(post, 4)} \\cdot ${hit / 100} + ${round(1 - post, 4)} \\cdot ${wrong / 100}} = ${round(again * 100)}\\,\\%$.` }] : []),
        ],
      };
    }
    const a = luck.pick([20, 25, 30, 40]), b = luck.pick([25, 30, 35]), c = 100 - a - b, bad = luck.different(3, 1, 8), share = [a, b, c], parts = share.map((s, i) => (s * bad[i]) / 1e4), all = sum(parts), at = luck.int(0, 2), name = "ABC"[at];
    return {
      question: `Three machines make all bolts of a factory:\n\n${table(["Machine", "Share of all bolts", "Of them faulty"], share.map((s, i) => ["ABC"[i], `${s} %`, `${bad[i]} %`]))}\n\nA bolt is picked at random.`,
      asks: [
        { label: "Chance that it is faulty", kind: "number", answer: all * 100, decimals: 2, unit: "%", slips: [[sum(bad) / 3, "The machines do not make equally many. Weigh each by its share."]] },
        { label: `It is faulty. Chance that it comes from ${name}`, kind: "number", answer: (parts[at] / all) * 100, decimals: 1, unit: "%", slips: [[parts[at] * 100, "Divide by the share of all bolts that are faulty."], [share[at], "That is without knowing that it is faulty."]] },
        { label: "It is fine. Chance that it comes from A", kind: "number", answer: ((a / 100) * (1 - bad[0] / 100)) / (1 - all) * 100, decimals: 1, unit: "%" },
      ],
      idea: "Share × faulty for each machine, added up, is the total. Each part divided by the total is the chance that a faulty one came from there.",
      steps: [
        { title: "Total probability", explain: `$${share.map((s, i) => `${s / 100} \\cdot ${bad[i] / 100}`).join(" + ")} = ${round(all, 5)}$, so ${round(all * 100)} % are faulty.` },
        { title: "Turn it round", explain: `$\\dfrac{${round(parts[at], 5)}}{${round(all, 5)}} = ${round((parts[at] / all) * 100)}\\,\\%$ of the faulty ones come from ${name}.` },
        { title: "And the good ones", explain: `$\\dfrac{${a / 100} \\cdot ${round(1 - bad[0] / 100, 2)}}{1 - ${round(all, 5)}} = ${round(((a / 100) * (1 - bad[0] / 100)) / (1 - all) * 100)}\\,\\%$ come from A.` },
      ],
    };
  },
};

const fact = (n: number): number => (n < 2 ? 1 : n * fact(n - 1));
const choose = (n: number, k: number) => fact(n) / fact(k) / fact(n - k);
const chance: Drill = {
  id: "binomial-poisson",
  course,
  title: "Binomial and Poisson",
  about: "Exactly, at least and on average",
  make(luck, level) {
    const poisson = level === 3 || (level === 2 && luck.next() < 0.5);
    if (!poisson) {
      const n = luck.int(5, level === 1 ? 6 : 12), p = luck.pick([0.1, 0.2, 0.25, 0.3, 0.4]), k = luck.int(1, 3), P = (i: number) => choose(n, i) * p ** i * (1 - p) ** (n - i), least = 1 - sum(Array.from({ length: k }, (_, i) => P(i)));
      return {
        question: `A packet gets lost with probability **${p}**, each one independently. **${n} packets** are sent.`,
        asks: [
          { label: `Exactly ${k} get lost`, kind: "number", answer: P(k), decimals: 4, slips: [[p ** k * (1 - p) ** (n - k), `That is one certain order. There are $\\binom{${n}}{${k}}$ ways to choose which ones.`]] },
          { label: `At least ${k === 1 ? "one gets" : `${k} get`} lost`, kind: "number", answer: least, decimals: 4, slips: [[1 - sum(Array.from({ length: k + 1 }, (_, i) => P(i))), `That is more than ${k}. "At least" has ${k} in it.`]] },
          ...(level === 2 ? [{ label: "Variance of the number lost", kind: "number" as const, answer: n * p * (1 - p), decimals: 3, slips: [[n * p, "That is the mean."]] as Numbers }] : []),
        ],
        idea: "$P(k) = \\binom{n}{k} p^k (1-p)^{n-k}$. For \"at least\", work out the opposite and take it from 1.",
        steps: [
          { title: `Exactly ${k}`, explain: `$\\binom{${n}}{${k}} \\cdot ${p}^{${k}} \\cdot ${round(1 - p)}^{${n - k}} = ${choose(n, k)} \\cdot ${round(p ** k, 6)} \\cdot ${round((1 - p) ** (n - k), 6)} = ${round(P(k), 5)}$.` },
          { title: `At least ${k}`, explain: `$1 - (${Array.from({ length: k }, (_, i) => round(P(i), 5)).join(" + ")}) = ${round(least, 5)}$.` },
          ...(level === 2 ? [{ title: "Variance", explain: `$np(1-p) = ${n} \\cdot ${p} \\cdot ${round(1 - p)} = ${round(n * p * (1 - p), 4)}$.` }] : []),
        ],
      };
    }
    const perMin = luck.pick([2, 3, 4, 6]), time = luck.pick([0.5, 1, 1.5, 2]), m = perMin * time, k = luck.int(1, 4), P = (i: number) => (Math.exp(-m) * m ** i) / fact(i), gap = luck.pick([20, 30, 40]), most = sum(Array.from({ length: k + 1 }, (_, i) => P(i)));
    if (time === 1 && level === 3) return null;
    return {
      question: `Requests reach a server at random, **${perMin} each minute** on average (a Poisson process). Look at **${time === 1 ? "1 minute" : time === 0.5 ? "30 seconds" : `${time} minutes`}**.`,
      asks: [
        { label: `Chance of exactly ${k}`, kind: "number", answer: P(k), decimals: 4, slips: [[(Math.exp(-perMin) * perMin ** k) / fact(k), "First work out how many come on average in this time."]] },
        { label: `Chance of at most ${k}`, kind: "number", answer: most, decimals: 4, slips: [[most - P(k), `"At most" has ${k} in it.`]] },
        ...(level === 3 ? [{ label: `Chance that none comes for ${gap} seconds`, kind: "number" as const, answer: Math.exp((-perMin * gap) / 60), decimals: 4, slips: [[1 - Math.exp((-perMin * gap) / 60), "That is the chance that one comes."]] as Numbers }] : []),
      ],
      idea: "First the mean for this stretch of time, $\\lambda$. Then $P(k) = e^{-\\lambda} \\lambda^k / k!$.",
      steps: [
        { title: "Mean", explain: `$\\lambda = ${perMin} \\cdot ${time} = ${m}$.` },
        { title: `Exactly ${k}`, explain: `$e^{-${m}} \\cdot ${m}^{${k}} / ${k}! = ${round(P(k), 5)}$.` },
        { title: `At most ${k}`, explain: `$${Array.from({ length: k + 1 }, (_, i) => round(P(i), 5)).join(" + ")} = ${round(most, 5)}$.` },
        ...(level === 3 ? [{ title: "A gap", explain: `In ${gap} seconds ${round((perMin * gap) / 60, 3)} come on average. None: $e^{-${round((perMin * gap) / 60, 3)}} = ${round(Math.exp((-perMin * gap) / 60), 5)}$.` }] : []),
      ],
    };
  },
};

const numeric: Drill = {
  id: "numerical-methods",
  course,
  title: "Numerical methods",
  about: "Newton-Raphson, trapezoidal and Simpson's rule",
  make(luck, level) {
    if (level === 2 || (level === 3 && luck.next() < 0.5)) {
      const c = [luck.int(-3, 5), luck.int(-3, 4), luck.int(1, 3), level === 3 ? luck.int(1, 2) : 0], f = (x: number) => c[0] + c[1] * x + c[2] * x * x + c[3] * x ** 3, n = 4, a = luck.int(0, 1), w = luck.pick([0.5, 1]), ys = Array.from({ length: n + 1 }, (_, i) => f(a + i * w)), end = a + n * w;
      const trap = (w / 2) * (ys[0] + 2 * (ys[1] + ys[2] + ys[3]) + ys[4]), simp = (w / 3) * (ys[0] + 4 * (ys[1] + ys[3]) + 2 * ys[2] + ys[4]);
      const text = `${c[3] ? plus(c[3], "x^3", true) : ""}${plus(c[2], "x^2", !c[3])}${c[1] ? plus(c[1], "x") : ""}${c[0] ? plus(c[0]) : ""}`;
      return {
        question: `$$\\int_{${a}}^{${end}} (${text})\\,dx$$\n\nWork it out with **4 strips** of equal width.`,
        asks: [
          { label: "Trapezoidal rule", kind: "number", answer: trap, decimals: 3, slips: [[w * sum(ys), "The first and the last value count only half."], [simp, "That is Simpson's rule."]] },
          { label: "Simpson's 1/3 rule", kind: "number", answer: simp, decimals: 3, slips: [[(w / 3) * (ys[0] + 2 * (ys[1] + ys[3]) + 4 * ys[2] + ys[4]), "The 4 goes with the odd ones, the 2 with the even ones inside."], [trap, "That is the trapezoidal rule."]] },
        ],
        idea: "Trapezoidal: h/2 · (first + last + 2 · all between). Simpson: h/3 · (first + last + 4 · odd ones + 2 · even ones).",
        steps: [
          { title: "Values", explain: `$h = ${w}$.\n\n${table(["x", ...ys.map((_, i) => String(a + i * w))], [["f(x)", ...ys.map((y) => round(y, 4))]])}` },
          { title: "Trapezoidal", explain: `$\\tfrac{${w}}{2} (${round(ys[0], 4)} + ${round(ys[4], 4)} + 2 \\cdot ${round(ys[1] + ys[2] + ys[3], 4)}) = ${round(trap, 4)}$.` },
          { title: "Simpson", explain: `$\\tfrac{${w}}{3} (${round(ys[0], 4)} + ${round(ys[4], 4)} + 4 \\cdot ${round(ys[1] + ys[3], 4)} + 2 \\cdot ${round(ys[2], 4)}) = ${round(simp, 4)}$. For a polynomial up to degree 3, that is exact.` },
        ],
      };
    }
    const cube = level === 3, N = cube ? luck.pick([10, 15, 20, 25, 30, 50]) : luck.pick([2, 3, 5, 6, 7, 10, 11, 13]), x0 = Math.ceil(cube ? Math.cbrt(N) : Math.sqrt(N)), step = (x: number) => (cube ? x - (x ** 3 - N) / (3 * x * x) : x - (x * x - N) / (2 * x)), x1 = step(x0), x2 = step(x1), pow = cube ? 3 : 2, F = (x: number) => x ** pow - N;
    return {
      question: `Find the root of $f(x) = x^${pow} - ${N}$ with **Newton-Raphson**. Start at $x_0 = ${x0}$.`,
      asks: [
        { label: "x₁", kind: "number", answer: x1, decimals: 4, slips: [[x0 + F(x0) / (pow * x0 ** (pow - 1)), "Take the fraction away, do not add it."]] },
        { label: "x₂", kind: "number", answer: x2, decimals: 4 },
      ],
      idea: "$x_{n+1} = x_n - f(x_n) / f'(x_n)$: follow the tangent down to the axis.",
      steps: [
        { title: "The derivative", explain: `$f'(x) = ${pow}x${cube ? "^2" : ""}$.` },
        { title: "First step", explain: `$x_1 = ${x0} - \\dfrac{${round(F(x0), 5)}}{${round(pow * x0 ** (pow - 1), 5)}} = ${round(x1, 5)}$.` },
        { title: "Second step", explain: `$x_2 = ${round(x1, 5)} - \\dfrac{${round(F(x1), 5)}}{${round(pow * x1 ** (pow - 1), 5)}} = ${round(x2, 5)}$. The true root is ${round(N ** (1 / pow), 5)}.` },
      ],
    };
  },
};

export const MATHS = [eigen, bayes, chance, numeric];
