"""Symbolic answer checks with SymPy.

Inputs come from students and models, so they are validated against a strict
whitelist before SymPy sees them: no quotes, attribute access, dunders,
brackets or Python names - only maths.
"""

from __future__ import annotations

import random
import re

import sympy as sp
from sympy.parsing.sympy_parser import (
    convert_xor,
    implicit_multiplication_application,
    parse_expr,
    standard_transformations,
)

MAX_LEN = 300

FUNCS = {
    "sin": sp.sin, "cos": sp.cos, "tan": sp.tan, "asin": sp.asin, "acos": sp.acos, "atan": sp.atan,
    "sinh": sp.sinh, "cosh": sp.cosh, "tanh": sp.tanh, "exp": sp.exp, "log": sp.log, "ln": sp.log,
    "sqrt": sp.sqrt, "abs": sp.Abs,
}
CONSTS = {"pi": sp.pi, "e": sp.E}

ALLOWED = re.compile(r"^[A-Za-z0-9_+\-*/^()=,. \t]*$")
IDENT = re.compile(r"[A-Za-z][A-Za-z0-9]*(?:_[A-Za-z0-9]+)?")
TRANSFORMS = standard_transformations + (convert_xor, implicit_multiplication_application)


class UnsafeExpression(ValueError):
    pass


def _validate(expr: str) -> str:
    s = expr.strip().replace("−", "-").replace("×", "*").replace("·", "*")
    if len(s) > MAX_LEN or not s:
        raise UnsafeExpression("Expression is empty or too long.")
    if not ALLOWED.match(s) or "__" in s:
        raise UnsafeExpression("Only numbers, letters, + - * / ^ and brackets are allowed.")
    if re.search(r"(?<![0-9])\.|\.(?![0-9])", s):
        raise UnsafeExpression("Dots are only allowed inside numbers.")
    return s


def parse(expr: str) -> sp.Expr:
    s = _validate(expr)
    # Accept "y = ..." by checking the right-hand side.
    if s.count("=") == 1:
        s = s.split("=", 1)[1]
    elif "=" in s:
        raise UnsafeExpression("Use at most one '='.")
    local: dict[str, object] = {}
    for name in set(IDENT.findall(s)):
        local[name] = FUNCS.get(name) or CONSTS.get(name) or sp.Symbol(name)
    glob = {"__builtins__": {}, "Integer": sp.Integer, "Float": sp.Float, "Rational": sp.Rational, "Symbol": sp.Symbol}
    return parse_expr(s, local_dict=local, global_dict=glob, transformations=TRANSFORMS, evaluate=True)


def equivalent(a: str, b: str) -> bool | None:
    """True/False if decided; None if SymPy could not tell."""
    ea, eb = parse(a), parse(b)
    diff = sp.simplify(ea - eb)
    if diff == 0:
        return True
    syms = sorted(diff.free_symbols, key=str)
    if not syms:
        try:
            return abs(complex(sp.N(diff))) < 1e-9
        except TypeError:
            return None
    # Numeric spot checks when simplify cannot finish the job.
    rng = random.Random(0)
    for _ in range(6):
        point = {s: rng.uniform(0.3, 2.7) for s in syms}
        try:
            va, vb = complex(sp.N(ea.subs(point))), complex(sp.N(eb.subs(point)))
        except (TypeError, ZeroDivisionError):
            return None
        if abs(va - vb) > 1e-7 * max(1.0, abs(va), abs(vb)):
            return False
    # sqrt(x^2) and x agree for a length but not for every number. That is not ours to decide.
    # One negative at a time, so that sqrt(L*C) stays equal to sqrt(L)*sqrt(C).
    for negative in syms:
        point = {s: rng.uniform(0.3, 2.7) * (-1 if s == negative else 1) for s in syms}
        try:
            va, vb = complex(sp.N(ea.subs(point))), complex(sp.N(eb.subs(point)))
        except (TypeError, ZeroDivisionError):
            continue
        real = abs(va.imag) + abs(vb.imag) < 1e-9
        if real and abs(va - vb) > 1e-7 * max(1.0, abs(va), abs(vb)):
            return None
    return True
