import math

import pytest

from openchalk_engine.compute import run_steps
from openchalk_engine.mathcheck import equivalent
from openchalk_engine.worker import TooSlow, Worker


def last(*steps):
    out = run_steps(list(steps))[-1]
    assert out["ok"], out
    return out["numbers"]


@pytest.mark.parametrize(
    ("steps", "want"),
    [
        (["A = [[4,1],[2,3]]", "eigenvals(A)"], [5, 2]),
        (["inv([[2,1,1],[1,3,2],[1,0,0]])"], [0, 0, 1, -2, 1, 3, 3, -1, -5]),
        (["X = design([1,2,3,4])", "lstsq(X, [2,3,5,6])"], [0.5, 1.4]),
        (["softmax([2, 1, 0.1])"], [0.659001, 0.242433, 0.0985659]),
        (["h = sigmoid(0.5)", "o = 0.5*h", "(o - 1)*h"], [(0.5 * 0.6224593312 - 1) * 0.6224593312]),
        (["entropy([9, 5])"], [0.940286]),
        (["kl([0.5,0.5],[0.9,0.1])"], [0.510826]),
        (["f = x^3 + 2*x*y + y^2", "det(subs(hessian(f,[x,y]), x, 1, y, 2))"], [8]),
        (["integrate(x^2*exp(-x), x, 0, oo)"], [2]),
        (["singvals([[3,0],[4,5]])"], [math.sqrt(45), math.sqrt(5)]),
        (["0.01*0.95/(0.01*0.95 + 0.99*0.1)"], [0.0875576]),
        (["50 + normal_inv(0.975)*12/sqrt(36)"], [53.91993]),
        (["conv([[1,2,3],[4,5,6],[7,8,9]], [[1,0],[0,-1]])"], [-4, -4, -4, -4]),
        (["eigenvals([[2,1,0],[1,3,1],[0,1,4]])"], [4.732051, 3, 1.267949]),
        (["svar([2,4,4,4,5,5,7,9])"], [32 / 7]),
        (["np.linalg.det([[1,2],[3,4]])"], [-2]),
    ],
)
def test_values(steps, want):
    assert last(*steps) == pytest.approx(want, rel=1e-5)


def test_symbols_stay_symbolic():
    assert run_steps(["diff(x^2*sin(x), x)"])[0]["latex"].count("x") >= 3


@pytest.mark.parametrize(
    "bad",
    ["__import__('os')", "().__class__", "open('x')", "'a'*9", "(lambda: 1)()", "[x for x in [1] if x]", "9^9^9", "A.__dict__", "import os", "f'{1}'", "exec(1)", "eye(5000)", "factorial(10^9)"],
)
def test_refuses_anything_that_is_not_maths(bad):
    assert not run_steps([bad])[0]["ok"]


def test_a_bad_step_does_not_stop_the_rest():
    out = run_steps(["foo(1)", "1+1"])
    assert [o["ok"] for o in out] == [False, True]


def test_worker_stops_a_runaway_and_recovers():
    w = Worker()
    try:
        assert w.call("compute", ["1+1"])[0]["numbers"] == [2]
        with pytest.raises(TooSlow):
            w.call("compute", ["integrate(exp(sin(x^x))*log(cos(x)^x + tan(x)), x)"] * 20, timeout=0.5)
        assert w.call("equivalent", "x*(x+1)", "x^2+x") is True
    finally:
        w.stop()


def test_accepts_method_calls_and_lambda():
    out = run_steps(["f = diff((w-3)^2, w)", "w_1 = 0 - 0.1 * f.subs(w, 0)", "lambda = 2", "lambda * 3"])
    assert [r["ok"] for r in out] == [True] * 4
    assert out[1]["numbers"] == [0.6] and out[3]["numbers"] == [6]


def test_reads_how_models_write_sums():
    out = run_steps([
        "x = [2, 4, 4, 4, 5, 5, 7, 9]",
        "mu = sum(x) / 8",
        "s = sum((v - mu)^2 for v in x) / len(x)",
        "p = [0.5, 0.5]; q = [0.9, 0.1]; r = p / q",
        "sum(p * log(r))",
        "sum(a*log(a/b) for a, b in zip(p, q))",
        "int(2x * exp(-x), x, lower=0, upper=oo)",
        "1e-3 * 2(3)",
    ])
    assert [r["ok"] for r in out] == [True] * 8, out
    assert out[2]["numbers"] == [4]
    assert abs(out[4]["numbers"][0] - 0.510826) < 1e-5 and abs(out[5]["numbers"][0] - 0.510826) < 1e-5
    assert out[6]["numbers"] == [2] and abs(out[7]["numbers"][0] - 0.006) < 1e-12


def test_loops_stay_small():
    out = run_steps(["sum(k for k in range(100000))", "[a for a in [1] if a]", "[[a for a in range(200)] for b in range(200) for c in range(200)]"])
    assert not any(r["ok"] for r in out)


def test_unknown_functions_come_with_a_hint():
    first, second = run_steps(["sort([1, 2])", "eigenval([[1, 0], [0, 2]])"])
    assert "already sorted" in first["error"]
    assert "eigenvals" in second["error"]


def test_a_value_may_be_named_like_a_function():
    out = run_steps(["data = [2, 4, 6]", "mean = mean(data)", "var = sum((x - mean)^2 for x in data) / 2", "[mean, var]"])
    assert out[-1]["numbers"] == [4, 4]


def test_several_equations_at_once():
    out = run_steps(["x, y, lam = solve([y - lam, x - 2*lam, x + 2*y - 8], [x, y, lam])", "[x, y, x*y]"])
    assert out[-1]["numbers"] == [4, 2, 8]
    assert run_steps(["solve([a + b == 3, a - b == 1], [a, b])"])[0]["numbers"] == [2, 1]


def test_markov_chain():
    assert run_steps(["stationary([[0.9, 0.1], [0.5, 0.5]])"])[0]["numbers"] == pytest.approx([5 / 6, 1 / 6], abs=1e-5)
    assert not run_steps(["stationary([[0.9, 0.2], [0.5, 0.5]])"])[0]["ok"]


def test_functions_can_be_defined_and_called():
    out = run_steps(["x0 = 2", "f(x) = x^3 - 2*x - 5", "df = diff(f, x)", "x1 = x0 - f(x0)/df(x0)", "x2 = x1 - f(x1)/df(x1)"])
    assert out[-1]["numbers"][0] == pytest.approx(2.0945681)
    assert not run_steps(["a = 3", "a(2)"])[1]["ok"]


def test_t_statistic():
    assert run_steps(["tstat([5.1, 4.9, 5.6, 5.8, 6.0], 5)"])[0]["numbers"][0] == pytest.approx(2.30406, abs=1e-4)


def test_kl_between_normals():
    assert run_steps(["kl_normal(1, 2, 0, 1)"])[0]["numbers"][0] == pytest.approx(1.30685, abs=1e-4)


def test_roots_and_subs_with_lists():
    assert sorted(run_steps(["roots((4 - k)*(3 - k) - 2)"])[0]["numbers"]) == [2, 5]
    assert run_steps(["subs(x^2 + y, [x, y], [3, 1])"])[0]["numbers"] == [10]


def test_notation_models_use():
    assert run_steps(["g = diff(w^2, w) evaluated at w = 3"])[0]["numbers"] == [6]
    assert run_steps(["dot([1, 0], [[1, 2], [3, 4]])"])[0]["numbers"] == [1, 2]
    assert run_steps(["dot([[1, 2], [3, 4]], [1, 1])"])[0]["numbers"] == [3, 7]
    assert run_steps(["dot([1, 2], [3, 4])"])[0]["numbers"] == [11]


def test_letters_next_to_each_other():
    out = run_steps(["fxy = diff(diff(x^3 + 2xy + y^2, x), y)", "g = diff(2xy, x)", "g.subs({x: 1, y: 2})", "xy = 5", "2xy"])
    assert [out[i]["numbers"] for i in (0, 2, 4)] == [[2], [4], [10]]


def test_a_loop_that_ignores_its_variable_is_an_error():
    out = run_steps(["x = [2, 0, 1]", "sum((x - 1)^2 for i in range(3)) / 3", "sum((x[i] - 1)^2 for i in range(3)) / 3", "sum(1 for i in range(3))"])
    assert not out[1]["ok"] and "never uses i" in out[1]["error"]
    assert out[2]["numbers"][0] == pytest.approx(2 / 3)
    assert out[3]["numbers"] == [3]


def test_one_solution_is_a_number():
    out = run_steps(["w = solve(3*w - 6, w)", "v = (w - 3)^2 + 0.5*w^2", "w[0]"])
    assert [s["numbers"] for s in out] == [[2], [3], [2]]


def test_numeric_eigenvalues_and_vectors_come_in_one_fixed_form():
    """Three by three and up is worked out in decimals: largest first, +i before -i, vectors not flipped."""
    values, vectors = run_steps(["eigenvals([[0,1,2],[-1,0,3],[1,-3,1]])", "eigenvecs([[2,1,0],[1,3,1],[0,1,5]])"])
    assert values["text"] == "[1.21126, -0.105628 + 2.87136i, -0.105628 - 2.87136i]"
    v = vectors["numbers"]
    columns = [v[i::3] for i in range(3)]
    assert all(max(c, key=abs) > 0 and abs(sum(x * x for x in c) - 1) < 1e-9 for c in columns)
    assert abs(sum(a * b for a, b in zip(columns[0], columns[1], strict=True))) < 1e-9


def test_taylor_order_is_the_textbook_one():
    # "Second order" includes x^2.
    r = run_steps(["taylor(log(1+x), x, 0, 2)", "taylor(sin(x), x, 0, 3)"])
    assert [s["ok"] for s in r] == [True, True]
    assert r[0]["text"] == "-x^2/2 + x"
    assert r[1]["text"] == "-x^3/6 + x"


@pytest.mark.parametrize(
    ("steps", "want"),
    [
        (["dsolve(diff(y,x) + 2*y - exp(-x), y, x, [3])"], "exp(-x) + 2*exp(-2*x)"),
        (["dsolve(diff(y,t,2) + 4*diff(y,t) + 3*y, y, t, [1, 0])"], "3*exp(-t)/2 - exp(-3*t)/2"),
        (["R = 10", "C = 1/1000", "dsolve(R*C*diff(v,t) + v - 5, v, t, [0])"], "5 - 5*exp(-100*t)"),
        # Separating the variables here runs for minutes.
        (["dsolve(diff(P,t) - 0.03*P*(1-P/100), P, t, [10])"], "100/(1 + 9*exp(-3*t/100))"),
        (["F = (s+3)/(s^2+4*s+13)", "inv_laplace(F, s, t)"], "exp(-2*t)*(cos(3*t) + sin(3*t)/3)"),
        (["laplace(exp(-3*t), t, s)"], "1/(s + 3)"),
    ],
)
def test_differential_equations_and_laplace(steps, want):
    got = run_steps(steps)[-1]
    assert got["ok"], got
    assert equivalent(got["text"], want)


def test_dsolve_says_what_is_missing():
    assert "no derivative" in run_steps(["dsolve(y, y, x)"])[0]["error"]
    assert "2 starting" in run_steps(["dsolve(diff(y,x,2) + y, y, x, [1])"])[0]["error"]


def test_less_common_functions():
    lines = ["nullspace([[1,2,3],[2,4,6],[1,1,1]])", "atan2(1, 1) * 4 / pi", "hypot(3, 4)", "cot(pi / 4)", "mod(7, 3)", "lcm(4, 6)"]
    assert [s["numbers"] for s in run_steps(lines)] == [[1, -2, 1], [1], [5], [1], [1], [12]]


def test_no_fraction_of_a_hundred_digits():
    out = run_steps(["i = 0.09 / 12", "200000 * i / (1 - (1 + i)^(-36))"])[-1]
    assert out["latex"] == "6359.95"
    assert "frac" in run_steps(["8 / 19"])[-1]["latex"]


def test_vectors_worked_out_one_by_one_add_up_to_a_vector():
    out = run_steps(["w = softmax([0.7, 0, 0.7])", "V = [[1,0],[0,2],[3,1]]", "sum(w[i] * V[i] for i in range(3))", "w @ V", "sum([[1,2],[3,4]])"])
    assert len(out[2]["numbers"]) == 2
    assert out[2]["numbers"] == pytest.approx(out[3]["numbers"])
    assert out[4]["numbers"] == [10]


def test_loops_with_a_condition():
    lines = ["v = [5, 1, 4]", "[i for i, x in enumerate(v) if x == max(v)][0]", "sum(x for x in v if x < 5)", "[x for x in v if x >= 4]"]
    assert [s["numbers"] for s in run_steps(lines)[1:]] == [[0], [5], [5, 4]]
    assert not run_steps(["[x for x in [1,2] if x]"])[0]["ok"]
