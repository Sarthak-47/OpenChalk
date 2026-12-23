"""The website's stand-in for worker.py and the two /math routes in main.py.

compute.py and mathcheck.py are the engine's own files, unchanged.
"""

import json

from openchalk_engine import compute, mathcheck

JOBS = {"compute": compute.run_steps, "equivalent": mathcheck.equivalent}


def _check(job, args):
    """The limits main.py puts on a request."""
    if job == "compute":
        steps = args[0]
        if not 1 <= len(steps) <= compute.MAX_STEPS or any(len(s) > 2000 for s in steps):
            raise mathcheck.UnsafeExpression("Too many steps, or a step is too long.")
    elif any(len(s) > mathcheck.MAX_LEN for s in args):
        raise mathcheck.UnsafeExpression("Expression is empty or too long.")


def handle(job, args_json):
    """JSON in, JSON out. {"ok": false} is an answer too: this could not be worked out."""
    try:
        args = json.loads(args_json)
        _check(job, args)
        return json.dumps({"ok": True, "value": JOBS[job](*args)})
    except Exception as e:
        return json.dumps({"ok": False, "error": type(e).__name__})


def warm():
    """Touch what a first question needs, so the student does not wait for it."""
    compute.run_steps(["A = [[4,1],[2,3]]", "eigenvals(A)", "integrate(x*exp(-x), x, 0, 1)", "solve(x^2 - 2, x)", "sigmoid(0.5)", "diff(x^2*sin(x), x)"])
    mathcheck.equivalent("(x+1)^2", "x^2 + 2x + 1")
