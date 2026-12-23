import math

import pytest

from openchalk_engine.compute import run_steps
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
