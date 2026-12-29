"""A small, safe calculator language for the maths students meet in engineering,
statistics and machine learning, evaluated exactly with SymPy.

    A = [[4, 1], [2, 3]]
    eigenvals(A)

Programs come from language models and students, so this is not Python: the text
is parsed to a syntax tree and only the node types and functions listed here
exist. There is no attribute access, no indexing by string, no import.
"""

from __future__ import annotations

import ast
import difflib
import re

import sympy as sp
from mpmath import mp

MAX_STEPS = 40  # lib/solve.ts sends no more
MAX_PROGRAM = 4000
MAX_CELLS = 400
MAX_POWER_BITS = 4000


class ComputeError(ValueError):
    pass


# ---------- helpers ----------


def _mat(v) -> sp.Matrix:
    if isinstance(v, sp.MatrixBase):
        return sp.Matrix(v)
    if isinstance(v, (list, tuple)):
        if not v:
            raise ComputeError("empty list")
        if all(isinstance(r, (list, tuple)) for r in v):
            if len({len(r) for r in v}) != 1:
                raise ComputeError("matrix rows must have the same length")
            m = sp.Matrix([list(r) for r in v])
        elif any(isinstance(r, (list, tuple)) for r in v):
            raise ComputeError("mixed list of numbers and rows")
        else:
            m = sp.Matrix(list(v))
        if m.rows * m.cols > MAX_CELLS:
            raise ComputeError("matrix too large")
        return m
    raise ComputeError("expected a matrix like [[1, 2], [3, 4]] or a list")


def _items(v) -> list:
    if isinstance(v, (list, tuple)):
        flat = []
        for x in v:
            flat.extend(_items(x) if isinstance(x, (list, tuple, sp.MatrixBase)) else [x])
        return flat
    if isinstance(v, sp.MatrixBase):
        return list(v)
    return [v]


def _each(fn):
    """Apply a scalar function to a number, or to every entry of a list or matrix."""

    def go(v):
        if isinstance(v, (list, tuple)):
            return [go(x) for x in v]
        if isinstance(v, sp.MatrixBase):
            return v.applyfunc(fn)
        return fn(v)

    return go


def _scalar(v):
    if isinstance(v, sp.MatrixBase) and v.shape == (1, 1):
        return v[0, 0]
    if isinstance(v, (list, tuple, sp.MatrixBase)):
        raise ComputeError("expected a single number, got a matrix or list")
    return v


def _exactly(v) -> bool:
    return not any(sp.sympify(x).has(sp.Float) for x in _items(v))


def _num(v):
    """Decimals make exact eigenvalues explode, so work in rationals."""
    return sp.nsimplify(v, rational=True) if isinstance(v, sp.Float) else v


# ---------- functions ----------


def _mean(v):
    xs = _items(v)
    return sp.Add(*xs) / len(xs)


def _sum(*v):
    """All the numbers, except that vectors worked out one by one add up to a vector: sum(w[i] * V[i] for i in range(3))."""
    xs = v[0] if len(v) == 1 else v
    if isinstance(xs, (list, tuple)) and len(xs) > 1 and all(isinstance(x, sp.MatrixBase) for x in xs) and len({x.shape for x in xs}) == 1:
        total = xs[0]
        for x in xs[1:]:
            total = total + x
        return total
    return sp.Add(*_items(v))


def _var(v, ddof=0):
    xs = _items(v)
    if len(xs) <= ddof:
        raise ComputeError("not enough values")
    m = _mean(xs)
    return sp.Add(*[(x - m) ** 2 for x in xs]) / (len(xs) - ddof)


def _cov(a, b, ddof=0):
    xs, ys = _items(a), _items(b)
    if len(xs) != len(ys) or len(xs) <= ddof:
        raise ComputeError("lists must have the same length")
    mx, my = _mean(xs), _mean(ys)
    return sp.Add(*[(x - mx) * (y - my) for x, y in zip(xs, ys, strict=True)]) / (len(xs) - ddof)


def _median(v):
    xs = sorted(_items(v), key=lambda x: float(x))
    n = len(xs)
    return xs[n // 2] if n % 2 else (xs[n // 2 - 1] + xs[n // 2]) / 2


def _softmax(v):
    xs = _items(v)
    top = sp.Add(*[sp.exp(x) for x in xs])
    return [sp.exp(x) / top for x in xs]


def _log(x, base=None):
    f = sp.log if base is None else lambda y: sp.log(y) / sp.log(_scalar(base))
    return _each(f)(x)


def _plogp(p, base):
    return sp.Integer(0) if p == 0 else p * sp.log(p) / sp.log(base)


def _entropy(p, base=2):
    xs = _items(p)
    total = sp.Add(*xs)
    return -sp.Add(*[_plogp(x / total, _scalar(base)) for x in xs])


def _kl(p, q):
    ps, qs = _items(p), _items(q)
    if len(ps) != len(qs):
        raise ComputeError("lists must have the same length")
    return sp.Add(*[sp.Integer(0) if a == 0 else a * sp.log(a / b) for a, b in zip(ps, qs, strict=True)])


def _cross_entropy(p, q):
    ps, qs = _items(p), _items(q)
    if len(ps) != len(qs):
        raise ComputeError("lists must have the same length")
    return -sp.Add(*[sp.Integer(0) if a == 0 else a * sp.log(b) for a, b in zip(ps, qs, strict=True)])


def _dot(a, b):
    # As in numpy: with a matrix this is the matrix product.
    shapes = [m.shape if isinstance(m, sp.MatrixBase) else _mat(m).shape for m in (a, b)]
    if any(1 not in s for s in shapes):
        x, y = _mat(a), _mat(b)
        x = x.T if x.cols == 1 and x.rows == y.rows else x
        y = y.T if y.rows == 1 and x.cols == y.cols else y
        if x.cols != y.rows:
            raise ComputeError("the shapes do not fit")
        return x * y
    xs, ys = _items(a), _items(b)
    if len(xs) != len(ys):
        raise ComputeError("vectors must have the same length")
    return sp.Add(*[x * y for x, y in zip(xs, ys, strict=True)])


def _norm(v, p=2):
    xs = _items(v)
    if p in (sp.oo,):
        return sp.Max(*[sp.Abs(x) for x in xs])
    return sp.Add(*[sp.Abs(x) ** p for x in xs]) ** (sp.Integer(1) / p)


def _eigs(m) -> list:
    """Eigenvalues with repeats, largest first."""
    a = _mat(m)
    if a.rows != a.cols:
        raise ComputeError("eigenvalues need a square matrix")
    a = a.applyfunc(_num)
    out: list = []
    if a.rows <= 2 or a.free_symbols:
        for value, k in a.eigenvals().items():
            out += [sp.simplify(value)] * k
    else:
        try:
            for value, k in a.eigenvals(rational=True).items():
                out += [value] * k
        except (NotImplementedError, sp.MatrixError):
            out = []
        # Cubic formulas are exact and unreadable: numbers are more use.
        if not out or any(sp.count_ops(v) > 12 for v in out):
            out = [sp.nsimplify(0) if abs(v) < 1e-12 else sp.N(v, 15) for v in _numeric_eigs(a)]
    return sorted(out, key=lambda v: -float(sp.re(sp.N(v)))) if not a.free_symbols else out


def _numeric_pairs(a: sp.Matrix) -> list[tuple[complex, list[complex]]]:
    """Eigenvalues with unit eigenvectors, largest first and always in the same order.

    mpmath, not numpy: it comes with SymPy, so the website runs these very lines too.
    """
    n = a.rows
    with mp.workdps(20):
        m = mp.matrix([[mp.mpmathify(x) for x in row] for row in a.evalf(20).tolist()])
        size = max(abs(x) for x in m) or 1
        symmetric = all(abs(m[i, j] - mp.conj(m[j, i])) <= 1e-12 * size for i in range(n) for j in range(i))
        values, vectors = mp.eighe(m) if symmetric else mp.eig(m)
        pairs = []
        for j in range(n):
            value = complex(values[j])
            if abs(value.imag) < 1e-10 * (1 + abs(value)):
                value = complex(value.real)
            column = [vectors[i, j] for i in range(n)]
            # A vector may point either way: make its largest entry positive.
            lead = max(column, key=lambda x: round(float(abs(x)), 12))
            scale = mp.norm(column) * (lead / abs(lead))
            pairs.append((value, [complex(x / scale) for x in column]))
    return sorted(pairs, key=lambda p: (-round(p[0].real, 12), -p[0].imag))


def _plain(z: complex) -> sp.Expr:
    return sp.Float(z.real) if z.imag == 0 or abs(z.imag) < 1e-14 * abs(z) else sp.sympify(z)


def _numeric_eigs(a: sp.Matrix) -> list:
    return [_plain(value) for value, _ in _numeric_pairs(a)]


def _eigvecs(m) -> list:
    """Unit eigenvectors as columns, in the order of eigenvals()."""
    a = _mat(m).applyfunc(_num)
    vecs = []
    for value in dict.fromkeys(_eigs(a)):
        if isinstance(value, sp.Float) or value.has(sp.Float):
            columns = [vector for _, vector in _numeric_pairs(a)]
            return sp.Matrix([[_plain(x) for x in row] for row in zip(*columns, strict=True)])
        for vec in (a - value * sp.eye(a.rows)).nullspace(simplify=True):
            vecs.append(sp.simplify(vec / vec.norm()))
    if not vecs:
        raise ComputeError("no eigenvectors found")
    return sp.Matrix.hstack(*vecs)


def _singvals(m) -> list:
    a = _mat(m)
    s = a.T * a if a.cols <= a.rows else a * a.T
    return [sp.sqrt(sp.simplify(v)) for v in _eigs(s)]


def _solve_linear(a, b):
    m, v = _mat(a), _mat(b)
    if m.rows == m.cols and m.det() != 0:
        return m.LUsolve(v).applyfunc(sp.simplify)
    raise ComputeError("the matrix is singular or not square; use lstsq")


def _lstsq(x, y):
    m, v = _mat(x), _mat(y)
    g = m.T * m
    if g.det() == 0:
        raise ComputeError("the columns are not independent")
    return g.LUsolve(m.T * v).applyfunc(sp.simplify)


def _design(x):
    """A column of ones in front: the design matrix of a regression."""
    m = _mat(x)
    return sp.ones(m.rows, 1).row_join(m)


def _symbols(v) -> list:
    out = _items(v)
    if not all(isinstance(s, sp.Symbol) for s in out):
        raise ComputeError("expected variable names")
    return out


def _diff(f, x, n=1):
    n = int(n)
    if not 0 < n <= 8:
        raise ComputeError("order must be 1 to 8")
    x = _symbols(x)[0]
    return _each(lambda g: sp.simplify(sp.diff(g, x, n)))(f)


def _grad(f, xs):
    return [sp.simplify(sp.diff(_scalar(f), x)) for x in _symbols(xs)]


def _hessian(f, xs):
    return sp.hessian(_scalar(f), _symbols(xs)).applyfunc(sp.simplify)


def _jacobian(fs, xs):
    return sp.Matrix(_items(fs)).jacobian(_symbols(xs)).applyfunc(sp.simplify)


def _subs(f, *pairs):
    """subs(f, x, 1), subs(f, x, 1, y, 2) or subs(f, [x, y], [1, 2])."""
    if len(pairs) == 2 and isinstance(pairs[0], (list, tuple)):
        xs, vs = _symbols(pairs[0]), _items(pairs[1])
        if len(xs) != len(vs):
            raise ComputeError("subs needs one value for each variable")
        pairs = tuple(v for pair in zip(xs, vs, strict=True) for v in pair)
    if len(pairs) % 2 or not pairs:
        raise ComputeError("use subs(f, x, 1, y, 2)")
    m = {pairs[i]: _scalar(pairs[i + 1]) for i in range(0, len(pairs), 2)}
    return _each(lambda g: sp.sympify(g).subs(m, simultaneous=True))(f)


def _integrate(f, x, a=None, b=None):
    x = _symbols(x)[0]
    f = _scalar(f)
    out = sp.integrate(f, x) if a is None else sp.integrate(f, (x, _scalar(a), _scalar(b)))
    if out.has(sp.Integral):
        if a is None:
            raise ComputeError("no closed form")
        out = sp.N(out)
    # Assume the convergent case when a condition on a parameter is attached.
    if isinstance(out, sp.Piecewise):
        out = out.args[0][0]
    return sp.simplify(out)


def _limit(f, x, a):
    return sp.limit(_scalar(f), _symbols(x)[0], _scalar(a))


def _solve(eq, x):
    xs = _symbols(x)
    eqs = _items(eq) if isinstance(eq, (list, tuple, sp.MatrixBase)) else [eq]
    out = sp.solve(eqs, xs, dict=True)
    if not out:
        raise ComputeError("no solution found")
    if len(xs) == 1:
        found = [sp.simplify(s[xs[0]]) for s in out if xs[0] in s]
        return found[0] if len(found) == 1 else found
    return [[sp.simplify(s.get(v, v)) for v in xs] for s in out[:6]] if len(out) > 1 else [sp.simplify(out[0].get(v, v)) for v in xs]


def _dsolve(eq, y, x, start=None, at=0):
    """The solution of a differential equation. start holds y, y', ... at x = at."""
    order = sp.ode_order(eq, y)
    if not order:
        raise ComputeError("there is no derivative of the unknown; write diff(y, x)")
    given = [] if start is None else [_scalar(v) for v in _items(start)]
    if given and len(given) != order:
        raise ComputeError(f"an equation of order {order} needs {order} starting value(s)")
    at = _scalar(at)
    ics = {(y.diff(x, k).subs(x, at) if k else y.subs(x, at)): v for k, v in enumerate(given)}
    # y' = y(1 - y): separating the variables takes minutes there, the substitution does not.
    hint = "Bernoulli" if "Bernoulli" in sp.classify_ode(eq, y) else "default"
    out = sp.dsolve(eq, y, hint=hint, ics=ics or None)
    if isinstance(out, list):
        out = out[0]
    if out.lhs != y or out.rhs.has(sp.Integral, y.func):
        raise ComputeError("no closed form")
    return sp.simplify(sp.expand(out.rhs))


def _laplace(f, t, s):
    p, q = sp.Symbol("t", positive=True), sp.Symbol("s", positive=True)
    out = sp.laplace_transform(sp.expand(_scalar(f)).subs(_symbols(t)[0], p), p, q, noconds=True)
    if out.has(sp.LaplaceTransform):
        raise ComputeError("no closed form")
    return sp.simplify(out).subs(q, _symbols(s)[0])


def _inv_laplace(f, s, t):
    """For t > 0, as tables give it."""
    p, q = sp.Symbol("t", positive=True), sp.Symbol("s")
    out = sp.inverse_laplace_transform(sp.apart(sp.together(_scalar(f).subs(_symbols(s)[0], q)), q), q, p)
    if out.has(sp.InverseLaplaceTransform):
        raise ComputeError("no closed form")
    return sp.simplify(out).subs(p, _symbols(t)[0])


def _roots(p):
    """Where an expression with one unknown is zero."""
    unknown = sorted(_scalar(p).free_symbols, key=str)
    if len(unknown) != 1:
        raise ComputeError("roots needs an expression with one unknown; use solve(f, x)")
    return _solve(p, unknown)


def _kl_normal(m1, s1, m2=0, s2=1):
    """D(P||Q) in nats for P = N(m1, s1^2) and Q = N(m2, s2^2)."""
    m1, s1, m2, s2 = (_scalar(v) for v in (m1, s1, m2, s2))
    return sp.log(s2 / s1) + (s1**2 + (m1 - m2) ** 2) / (2 * s2**2) - sp.Rational(1, 2)


def _tstat(data, mu=0):
    """One-sample t statistic, with the sample deviation (n - 1)."""
    return (_mean(data) - _scalar(mu)) / sp.sqrt(_var(data, 1) / len(_items(data)))


def _stationary(p):
    """The distribution a Markov chain settles into; rows of p are the current state."""
    m = _mat(p).applyfunc(_num)
    if m.rows != m.cols or any(sp.nsimplify(sum(m.row(i)) - 1) != 0 for i in range(m.rows)):
        raise ComputeError("each row of a transition matrix has to add up to 1")
    found = (m.T - sp.eye(m.rows)).nullspace()
    if len(found) != 1:
        raise ComputeError("this chain has no single stationary distribution")
    return [sp.nsimplify(x / sum(found[0])) for x in found[0]]


def _series_sum(f, k, a, b):
    return sp.simplify(sp.summation(_scalar(f), (_symbols(k)[0], _scalar(a), _scalar(b))))


def _taylor(f, x, a=0, n=4):
    x = _symbols(x)[0]
    n = int(n)
    if not 0 <= n <= 12:
        raise ComputeError("use an order from 0 to 12")
    # Order n means up to and including x^n, as in a textbook. SymPy's n is the first power left out.
    return sp.series(_scalar(f), x, _scalar(a), n + 1).removeO()


def _normal_pdf(x, mu=0, sd=1):
    return sp.exp(-((x - mu) ** 2) / (2 * sd**2)) / (sd * sp.sqrt(2 * sp.pi))


def _normal_cdf(x, mu=0, sd=1):
    return sp.N((1 + sp.erf((x - mu) / (sd * sp.sqrt(2)))) / 2, 15)


def _normal_inv(p, mu=0, sd=1):
    p = float(p)
    if not 0 < p < 1:
        raise ComputeError("probability must be between 0 and 1")
    return mu + sd * sp.sqrt(2) * sp.N(sp.erfinv(sp.Float(2 * p - 1)), 15)


def _binom_pmf(k, n, p):
    return sp.binomial(n, k) * p**k * (1 - p) ** (n - k)


def _binom_cdf(k, n, p):
    if int(k) > 2000:
        raise ComputeError("too many terms")
    return sp.Add(*[_binom_pmf(i, n, p) for i in range(int(k) + 1)])


def _poisson_pmf(k, lam):
    return lam**k * sp.exp(-lam) / sp.factorial(k)


def _factorial(n):
    if n.is_number and n > 2000:
        raise ComputeError("number too large")
    return sp.factorial(n)


def _argmax(v):
    xs = _items(v)
    return sp.Integer(max(range(len(xs)), key=lambda i: float(xs[i])) + 1)


def _matmul(a, b):
    if not isinstance(a, (list, sp.MatrixBase)) or not isinstance(b, (list, sp.MatrixBase)):
        return (_mat(a) if isinstance(a, list) else a) * (_mat(b) if isinstance(b, list) else b)
    ma, mb = _mat(a), _mat(b)
    # A flat list is a column; turn it when that is what makes the product work.
    if ma.cols != mb.rows and ma.cols == 1 and ma.rows == mb.rows:
        ma = ma.T
    if ma.cols != mb.rows:
        raise ComputeError(f"cannot multiply {ma.rows}x{ma.cols} by {mb.rows}x{mb.cols}")
    out = ma * mb
    return out[0, 0] if out.shape == (1, 1) else out


def _conv(x, k):
    """2-D convolution as CNNs do it (no flip, stride 1, no padding)."""
    a, b = _mat(x), _mat(k)
    r, c = a.rows - b.rows + 1, a.cols - b.cols + 1
    if r < 1 or c < 1:
        raise ComputeError("the kernel is larger than the input")
    return sp.Matrix(
        r, c, lambda i, j: sp.Add(*[a[i + p, j + q] * b[p, q] for p in range(b.rows) for q in range(b.cols)])
    )


def _zip(*vs):
    cols = [_items(v) for v in vs]
    if len({len(c) for c in cols}) != 1:
        raise ComputeError("lists must have the same length")
    return [list(r) for r in zip(*cols, strict=True)]


def _range(*v):
    r = range(*[int(x) for x in v])
    if len(r) > 200:
        raise ComputeError("range too long")
    return [sp.Integer(i) for i in r]


def _nullspace(m):
    found = _mat(m).applyfunc(_num).nullspace()
    return [list(v) for v in found] if found else [sp.Integer(0)]


FUNCS = {
    **{n: _each(getattr(sp, n)) for n in ("sin", "cos", "tan", "asin", "acos", "atan", "sinh", "cosh", "tanh", "exp", "sqrt", "erf", "gamma", "floor")},
    **{n: _each(getattr(sp, n)) for n in ("cot", "sec", "csc", "cbrt")}, "atan2": lambda y, x: sp.atan2(y, x), "hypot": lambda *v: sp.sqrt(sp.Add(*[x**2 for x in _items(v)])),
    "gcd": lambda *v: sp.gcd(list(_items(v))), "lcm": lambda *v: sp.lcm(list(_items(v))), "mod": lambda a, b: sp.Mod(a, b), "nullspace": _nullspace,
    "ceil": _each(sp.ceiling), "abs": _each(sp.Abs), "sign": _each(sp.sign),
    "log": _log, "ln": _log, "log2": lambda x: _log(x, 2), "log10": lambda x: _log(x, 10),
    "sigmoid": _each(lambda z: 1 / (1 + sp.exp(-z))), "relu": _each(lambda z: sp.Max(0, z)), "softmax": _softmax,
    "sum": _sum, "prod": lambda *v: sp.Mul(*_items(v)), "len": lambda v: sp.Integer(len(_items(v))),
    "max": lambda *v: sp.Max(*_items(v)), "min": lambda *v: sp.Min(*_items(v)), "argmax": _argmax,
    "mean": _mean, "median": _median, "var": _var, "svar": lambda v: _var(v, 1), "std": lambda v: sp.sqrt(_var(v)), "sstd": lambda v: sp.sqrt(_var(v, 1)),
    "cov": _cov, "scov": lambda a, b: _cov(a, b, 1), "corr": lambda a, b: _cov(a, b) / sp.sqrt(_var(a) * _var(b)),
    "dot": _dot, "norm": _norm, "cross": lambda a, b: _mat(a).cross(_mat(b)), "matmul": _matmul, "conv": _conv,
    "hadamard": lambda a, b: _mat(a).multiply_elementwise(_mat(b)), "outer": lambda a, b: _mat(a) * _mat(b).T,
    "transpose": lambda m: _mat(m).T, "det": lambda m: sp.simplify(_mat(m).applyfunc(_num).det()), "trace": lambda m: _mat(m).trace(),
    "inv": lambda m: _inv(m), "rank": lambda m: sp.Integer(_mat(m).applyfunc(_num).rank()), "rref": lambda m: _mat(m).applyfunc(_num).rref()[0],
    "eye": lambda n: _eye(n), "eigenvals": _eigs, "eigenvecs": _eigvecs, "singvals": _singvals,
    "solve_linear": _solve_linear, "stationary": _stationary, "tstat": _tstat, "kl_normal": _kl_normal, "roots": _roots, "Eq": lambda a, b: _binary(ast.Sub(), a, b), "lstsq": _lstsq, "design": _design,
    "diff": _diff, "grad": _grad, "hessian": _hessian, "jacobian": _jacobian, "subs": _subs,
    "zip": _zip, "enumerate": lambda v: [[sp.Integer(i), x] for i, x in enumerate(v if isinstance(v, (list, tuple)) else _items(v))], "range": _range, "integrate": _integrate, "integral": _integrate, "int": _integrate, "limit": _limit, "solve": _solve, "laplace": _laplace, "inv_laplace": _inv_laplace, "series_sum": _series_sum, "taylor": _taylor,
    "simplify": _each(sp.simplify), "expand": _each(sp.expand), "factor": _each(sp.factor),
    "factorial": _factorial, "binomial": lambda n, k: sp.binomial(n, k),
    "normal_pdf": _normal_pdf, "normal_cdf": _normal_cdf, "normal_inv": _normal_inv,
    "binom_pmf": _binom_pmf, "binom_cdf": _binom_cdf, "poisson_pmf": _poisson_pmf,
    "entropy": _entropy, "kl": _kl, "cross_entropy": _cross_entropy,
}  # fmt: skip
CALCULUS = {"laplace", "inv_laplace", "diff", "grad", "hessian", "jacobian", "integrate", "integral", "int", "limit", "solve", "taylor", "series_sum"}
CONSTS = {"pi": sp.pi, "e": sp.E, "E": sp.E, "oo": sp.oo, "inf": sp.oo, "infinity": sp.oo, "infty": sp.oo}
# What models write out of habit.
PREFIX = re.compile(r"\b(?:np|numpy|sp|sympy|math|scipy|stats)\.(?:linalg\.)?")


# "2x" and "3(x+1)", but not "1e-5".
IMPLICIT = re.compile(r"(?<![\w.])(\d+(?:\.\d+)?)(?![\d.]|[eE][-+]?\d)(?=[A-Za-z(])")


def _inv(m):
    a = _mat(m).applyfunc(_num)
    if a.rows != a.cols or a.det() == 0:
        raise ComputeError("this matrix has no inverse")
    return a.inv().applyfunc(sp.simplify)


def _eye(n):
    if not 0 < int(n) <= 12:
        raise ComputeError("size must be 1 to 12")
    return sp.eye(int(n))


# ---------- evaluation ----------


def _pow(a, b):
    if isinstance(a, sp.MatrixBase):
        if a.cols == 1 and a.rows > 1 and not isinstance(b, sp.MatrixBase):
            return a.applyfunc(lambda x: _pow(x, b))
        if b == -1:
            return _inv(a)
        if not getattr(b, "is_Integer", False) or not 0 <= int(b) <= 50:
            raise ComputeError("matrix powers must be whole numbers up to 50")
        return a ** int(b)
    if getattr(a, "is_number", False) and getattr(b, "is_number", False):
        size = float(sp.log(sp.Max(2, sp.Abs(sp.N(a)))) / sp.log(2)) * abs(float(sp.re(sp.N(b))))
        if size > MAX_POWER_BITS:
            raise ComputeError("number too large")
    return a**b


def _binary(op, a, b):
    ma, mb = isinstance(a, (list, sp.MatrixBase)), isinstance(b, (list, sp.MatrixBase))
    if isinstance(op, ast.Pow):
        return _pow(_mat(a) if ma else a, b)
    if isinstance(op, ast.MatMult):
        return _matmul(a, b)
    if isinstance(op, (ast.Add, ast.Sub)):
        if ma and mb:
            x, y = _mat(a), _mat(b)
            if x.shape != y.shape:
                raise ComputeError("sizes do not match")
            return x + y if isinstance(op, ast.Add) else x - y
        if ma or mb:
            m, s = (_mat(a), b) if ma else (_mat(b), a)
            if isinstance(op, ast.Add):
                return m.applyfunc(lambda v: v + s)
            return m.applyfunc(lambda v: v - s) if ma else m.applyfunc(lambda v: s - v)
        return a + b if isinstance(op, ast.Add) else a - b
    if isinstance(op, ast.Mult):
        if ma and mb:
            x, y = _mat(a), _mat(b)
            # Two columns of the same length can only mean item by item.
            return x.multiply_elementwise(y) if x.shape == y.shape and x.cols == 1 and x.rows > 1 else _matmul(a, b)
        return _mat(a) * b if ma else a * _mat(b) if mb else a * b
    if isinstance(op, ast.Div):
        if mb:
            y = _mat(b)
            if y.cols == 1 and not any(v == 0 for v in y) and (not ma or _mat(a).shape == y.shape):
                return y.applyfunc(lambda v: 1 / v).multiply_elementwise(_mat(a)) if ma else y.applyfunc(lambda v: a / v)
            raise ComputeError("cannot divide by a matrix; use inv()")
        if b == 0:
            raise ComputeError("division by zero")
        return _mat(a) / b if ma else a / b
    raise ComputeError("operation not supported")


# "g = diff(f, x) evaluated at x = 1"
EVALUATED = re.compile(r"((?:^|[;\n])\s*(?:[A-Za-z]\w*\s*=(?!=)\s*)?)([^;\n]+?)\s+(?:evaluated\s+)?at\s+([A-Za-z]\w*)\s*=\s*([^;,\n]+)")
PRODUCT = re.compile(r"(?<![\w.])(\d+(?:\.\d+)?)([a-z]{2,3})(?![\w(])")
DEFINITION = re.compile(r"(^|[;\n])\s*([A-Za-z]\w*)\(\s*([A-Za-z]\w*(?:\s*,\s*[A-Za-z]\w*)*)\s*\)\s*=(?!=)")

HINTS = {
    "sort": "eigenvals and singvals are already sorted, largest first; otherwise use max or min",
    "sorted": "eigenvals and singvals are already sorted, largest first; otherwise use max or min",
    "eig": "use eigenvals(A) or eigenvecs(A)",
    "svd": "use singvals(A)",
    "derivative": "use diff(f, x)",
    "inverse_laplace": "use inv_laplace(F, s, t)",
    "ode": "use dsolve(equation, y, x, [starting values])",
    "percentile": "use normal_inv(p) for a normal distribution",
}


def _unknown(name: str) -> str:
    hint = HINTS.get(name.lower())
    if not hint and (close := difflib.get_close_matches(name.lower(), FUNCS, 1, 0.75)):
        hint = f"did you mean {close[0]}?"
    return f"unknown function {name}" + (f": {hint}" if hint else "")


class Program:
    """Runs statements one after another; names carry over between them."""

    def __init__(self) -> None:
        self.names: dict[str, object] = {}
        # The unknowns of functions defined as f(x) = ...
        self.made: dict[str, list[sp.Symbol]] = {}
        # Single letters met so far, to read 2xy as 2*x*y.
        self.letters: set[str] = set()

    def run(self, source: str):
        """Evaluate a line or several (split by newline or ';'). Returns the last value."""
        text = PREFIX.sub("", source).replace("^", "**").replace("−", "-").replace("×", "*").replace("·", "*").replace("π", "pi")
        text = re.sub(r"\blambda\b", "lam", text)  # a reserved word to the parser
        self.letters |= set(re.findall(r"(?<![A-Za-z_])[a-z](?!\w)", text))
        text = PRODUCT.sub(self._product, text)
        text = IMPLICIT.sub(r"\1*", text)
        text = EVALUATED.sub(r"\1subs(\2, \3, \4)", text)
        text = DEFINITION.sub(r"\1\2 = lambda \3: ", text)  # f(x) = x^2
        if len(text) > MAX_PROGRAM:
            raise ComputeError("program too long")
        try:
            tree = ast.parse(text.strip(), mode="exec")
        except (SyntaxError, ValueError, RecursionError) as e:
            raise ComputeError(f"cannot read this: {getattr(e, 'msg', 'syntax error')}") from e
        if not tree.body or len(tree.body) > 60:
            raise ComputeError("nothing to compute" if not tree.body else "too many lines")
        value = None
        for node in tree.body:
            if isinstance(node, ast.Assign) and len(node.targets) == 1:
                target = node.targets[0]
                if isinstance(node.value, ast.Lambda) and isinstance(target, ast.Name):
                    value = self._define(target.id, [a.arg for a in node.value.args.args], node.value.body)
                    continue
                value = self._eval(node.value)
                if isinstance(target, ast.Name):
                    self._set(target.id, value)
                elif isinstance(target, ast.Tuple) and all(isinstance(t, ast.Name) for t in target.elts):
                    parts = _items(value)
                    if len(parts) != len(target.elts):
                        raise ComputeError("number of names and values differ")
                    for t, v in zip(target.elts, parts, strict=True):
                        self._set(t.id, v)
                else:
                    raise ComputeError("can only assign to a name")
            elif isinstance(node, ast.Expr):
                value = self._eval(node.value)
            else:
                raise ComputeError("only assignments and expressions are allowed")
        return value

    def _set(self, name: str, value) -> None:
        # "mean = mean(data)" is what everybody writes: the value and the function live side by side.
        self.names[name] = value

    def _eval(self, node: ast.expr, depth: int = 0):
        if depth > 60:
            raise ComputeError("expression too deep")
        go = lambda n: self._eval(n, depth + 1)
        match node:
            case ast.Constant(value=bool() | str() | bytes() | None):
                raise ComputeError("only numbers are allowed")
            case ast.Constant(value=int() as v):
                return sp.Integer(v)
            case ast.Constant(value=float() as v):
                # 0.1 means one tenth, not the nearest binary fraction.
                return sp.Rational(str(v))
            case ast.Name(id=name):
                if name.startswith("_"):
                    raise ComputeError("name not allowed")
                if name in self.names:
                    return self.names[name]
                if name in CONSTS:
                    return CONSTS[name]
                if name in FUNCS:
                    raise ComputeError(f"{name} needs brackets")
                return sp.Symbol(name, real=True)
            case ast.List(elts=elts) | ast.Tuple(elts=elts):
                return [go(x) for x in elts]
            case ast.UnaryOp(op=ast.USub(), operand=x):
                v = go(x)
                return -_mat(v) if isinstance(v, list) else -v
            case ast.Compare(left=a, ops=[ast.Eq()], comparators=[b]):
                # An equation, for solve(): x + y == 3 means x + y - 3.
                return _binary(ast.Sub(), go(a), go(b))
            case ast.UnaryOp(op=ast.UAdd(), operand=x):
                return go(x)
            case ast.BinOp(left=a, op=op, right=b):
                return _binary(op, go(a), go(b))
            case ast.Subscript(value=v, slice=i):
                whole, at = go(v), go(i)
                if isinstance(whole, sp.Expr) and not isinstance(whole, sp.MatrixBase) and at == 0:
                    return whole  # solve(...)[0] when there is one solution
                return self._index(whole, at)
            case ast.Attribute(value=v, attr="T"):
                return _mat(go(v)).T
            case ast.GeneratorExp(elt=body, generators=[each]) | ast.ListComp(elt=body, generators=[each]):
                return self._each(body, each, go)
            case ast.Call(func=ast.Name(id=name), args=args, keywords=kw):
                args = [*args, *(k.value for k in kw)]
                if name in ("Matrix", "array", "matrix", "vector", "list", "float", "N", "round"):
                    return go(args[0]) if args else []
                if name in self.made or (name in self.names and name not in FUNCS):
                    return self._apply(name, [go(a) for a in args])
                if name == "dsolve":
                    return self._ode(args)
                if name not in FUNCS:
                    raise ComputeError(_unknown(name))
                try:
                    if name in CALCULUS and len(args) > 1:
                        return FUNCS[name](*self._with_unknown(args, go))
                    return FUNCS[name](*[go(a) for a in args])
                except TypeError as e:
                    raise ComputeError(f"wrong arguments for {name}") from e
            case ast.Call(func=ast.Attribute(value=v, attr=name), args=args, keywords=[]) if name in FUNCS:
                # f.subs(x, 1) means subs(f, x, 1), and so does f.subs({x: 1}).
                if name == "subs" and len(args) == 1 and isinstance(args[0], ast.Dict):
                    args = [a for pair in zip(args[0].keys, args[0].values, strict=True) for a in pair if a is not None]
                try:
                    return FUNCS[name](go(v), *[go(a) for a in args])
                except TypeError as e:
                    raise ComputeError(f"wrong arguments for {name}") from e
            case ast.Call():
                raise ComputeError("only plain function calls like det(A) are allowed")
        raise ComputeError("this is not supported")

    def _product(self, m: re.Match) -> str:
        """2xy is 2*x*y when x and y are letters of the problem and xy is not."""
        word = m[2]
        if word in self.names or word in FUNCS or word in CONSTS:
            return m[0]
        if all(c in self.names or c in self.letters for c in word):
            return f"{m[1]}*{'*'.join(word)}"
        return m[0]

    def _define(self, name: str, unknown: list[str], body: ast.expr):
        """f(x) = x^2: the x is an unknown, whatever it was before."""
        before = self.names
        self.names = {k: v for k, v in before.items() if k not in unknown}
        try:
            value = self._eval(body)
        finally:
            self.names = before
        self._set(name, value)
        self.made[name] = [sp.Symbol(a, real=True) for a in unknown]
        return value

    def _apply(self, name: str, values: list):
        """f(2) for an f that an earlier line worked out, such as a derivative."""
        f = _scalar(self.names[name])
        unknown = self.made.get(name) or sorted(sp.sympify(f).free_symbols, key=str)
        if len(unknown) != len(values):
            raise ComputeError(f"{name} is not a function of {len(values)} value(s); use subs({name}, x, 1)")
        return sp.sympify(f).subs(dict(zip(unknown, [_scalar(v) for v in values], strict=True)), simultaneous=True)

    def _with_unknown(self, args: list, go) -> list:
        """In diff(x^2, x) the x is an unknown, even when x also names some data."""
        names = {n.id for n in ([args[1]] if isinstance(args[1], ast.Name) else getattr(args[1], "elts", [])) if isinstance(n, ast.Name)}
        before = self.names
        self.names = {k: v for k, v in before.items() if k not in names or isinstance(v, sp.Symbol)}
        try:
            first = [go(a) for a in args[:2]]
        finally:
            self.names = before
        return [*first, *[go(a) for a in args[2:]]]

    def _ode(self, args: list[ast.expr]):
        """dsolve(diff(y, x) + 2*y - exp(-x), y, x, [3]): inside, y is a function of x."""
        if not 3 <= len(args) <= 5 or not all(isinstance(a, ast.Name) for a in args[1:3]):
            raise ComputeError("write dsolve(equation, y, x, [y(0), y'(0)])")
        y, x = args[1].id, args[2].id
        sx = sp.Symbol(x, real=True)
        fy = sp.Function(y)(sx)
        before = self.names
        self.names = {**{k: v for k, v in before.items() if k != x}, y: fy}
        try:
            eq = _scalar(self._eval(args[0]))
        finally:
            self.names = before
        return _dsolve(eq, fy, sx, *[self._eval(a) for a in args[3:]])

    def _each(self, body: ast.expr, each: ast.comprehension, go) -> list:
        """(x - mu)^2 for x in data. One loop over a short list, nothing more."""
        names = [each.target] if isinstance(each.target, ast.Name) else getattr(each.target, "elts", [])
        if len(each.ifs) > 1 or not names or not all(isinstance(t, ast.Name) for t in names):
            raise ComputeError("only simple loops like x^2 for x in data are allowed")
        # sum((x - mu)^2 for i in range(3)) with x a list adds the same thing three times.
        used = {n.id for n in ast.walk(body) if isinstance(n, ast.Name)}
        if used and not used & {t.id for t in names}:
            raise ComputeError(f"the loop never uses {names[0].id}; write x[{names[0].id}], or loop over the data: (x - mu)^2 for x in data")
        rows = go(each.iter)
        rows = rows if isinstance(rows, list) else _items(rows)
        if len(rows) > 200:
            raise ComputeError("list too long")
        before, out = dict(self.names), []
        try:
            for row in rows:
                parts = [row] if len(names) == 1 else list(row) if isinstance(row, (list, tuple)) else _items(row)
                if len(parts) != len(names):
                    raise ComputeError("number of names and values differ")
                for t, v in zip(names, parts, strict=True):
                    self._set(t.id, v)
                if all(self._holds(c, go) for c in each.ifs):
                    out.append(go(body))
        finally:
            self.names = before
        return out

    @staticmethod
    def _holds(node: ast.expr, go) -> bool:
        """The condition of a loop: x for x in data if x > 2."""
        if not isinstance(node, ast.Compare) or len(node.ops) != 1:
            raise ComputeError("only one simple condition such as x > 2 is allowed in a loop")
        gap = sp.N(_scalar(go(node.left)) - _scalar(go(node.comparators[0])), 15)
        if not gap.is_real:
            raise ComputeError("only numbers can be compared")
        same = abs(gap) < 1e-12
        match node.ops[0]:
            case ast.Eq():
                return bool(same)
            case ast.NotEq():
                return not same
            case ast.Lt():
                return not same and bool(gap < 0)
            case ast.LtE():
                return bool(same or gap < 0)
            case ast.Gt():
                return not same and bool(gap > 0)
            case ast.GtE():
                return bool(same or gap > 0)
        raise ComputeError("only one simple condition such as x > 2 is allowed in a loop")

    @staticmethod
    def _index(v, i):
        ix = [int(k) for k in _items(i)]
        try:
            if isinstance(v, sp.MatrixBase):
                return v[tuple(ix)] if len(ix) == 2 else (v[ix[0]] if 1 in v.shape else v.row(ix[0]))
            for k in ix:
                v = v[k]
            return v
        except (IndexError, TypeError) as e:
            raise ComputeError("index out of range") from e


# ---------- results ----------


def _tidy(v):
    """Exact when that is short, otherwise a decimal."""
    v = sp.sympify(v)
    if v.free_symbols:
        return sp.simplify(v)
    if v.is_Rational and not v.is_Integer and len(str(v)) > 14:
        return sp.N(v, 12)
    if v.is_Rational or not v.is_number:
        return v
    if sp.count_ops(v) <= 6 and not v.has(sp.Float):
        return v
    n = sp.N(v, 12)
    if abs(sp.im(n)) < 1e-10:
        n = sp.re(n)
    return n


def _decimal(v) -> str:
    v = sp.sympify(v)
    if v.free_symbols:
        return str(v).replace("**", "^")
    if v in (sp.oo, -sp.oo) or v.has(sp.zoo, sp.nan):
        return str(v)
    c = complex(sp.N(v, 15))
    if abs(c.imag) > 1e-10:
        sign = "+" if c.imag >= 0 else "-"
        return f"{c.real:.6g} {sign} {abs(c.imag):.6g}i"
    return f"{c.real:.6g}"


def _latex_one(v) -> str:
    t = _tidy(v)
    if isinstance(t, sp.Float):
        return _decimal(t)
    text = sp.latex(t, ln_notation=True)
    # Exact and decimal together, unless they say the same.
    if not t.free_symbols and t.is_number and not t.is_Integer and t.is_finite:
        return f"{text} \\approx {_decimal(t)}"
    return text


def describe(v) -> dict:
    """The value as LaTeX, as plain text, and as a flat list of numbers."""
    if isinstance(v, (list, tuple)) and v and all(isinstance(r, (list, tuple)) and len(r) == len(v[0]) for r in v):
        v = _mat(v)
    if isinstance(v, sp.MatrixBase):
        rows = v.tolist()
        cell = (lambda x: sp.latex(_tidy(x))) if _exactly(v) and all(len(str(_tidy(x))) < 14 for x in v) else _decimal
        body = " \\\\ ".join(" & ".join(cell(x) for x in r) for r in rows)
        text = "[" + ", ".join("[" + ", ".join(_decimal(x) for x in r) + "]" for r in rows) + "]"
        latex = f"\\begin{{bmatrix}}{body}\\end{{bmatrix}}"
    elif isinstance(v, (list, tuple)):
        parts = [describe(x) for x in v]
        latex = ",\\; ".join(p["latex"] for p in parts)
        text = "[" + ", ".join(p["text"] for p in parts) + "]"
    else:
        latex, text = _latex_one(v), _decimal(v)
    numbers = []
    for x in _items(v):
        x = sp.sympify(x)
        if x.is_number and x.is_finite:
            c = complex(sp.N(x, 15))
            if abs(c.imag) < 1e-10:
                numbers.append(c.real)
    return {"latex": latex[:3000], "text": text[:3000], "numbers": numbers[:64]}


def run_steps(steps: list[str]) -> list[dict]:
    """Run each step in turn with shared names. A failed step does not stop the rest."""
    prog = Program()
    out = []
    for s in steps:
        try:
            out.append({"ok": True, **describe(prog.run(s))})
        except ComputeError as e:
            out.append({"ok": False, "error": str(e)})
        except (ArithmeticError, NotImplementedError, TypeError, ValueError, AttributeError, sp.SympifyError, RecursionError) as e:
            out.append({"ok": False, "error": f"could not compute this ({type(e).__name__})"})
    return out
