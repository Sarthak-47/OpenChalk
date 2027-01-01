"""Runs a student's Python and writes down what every line did.

Loaded by worker.js into Python in the browser (Pyodide). Everything goes in and
comes out as JSON. Nothing here trusts the student's code to stop: the page ends
the worker when it takes too long.
"""

import ast
import builtins
import collections
import copy
import io
import json
import math
import operator
import sys
import traceback
import types

FILE = "<your code>"
MAX_STEPS = 2500
MAX_OUT = 20_000
MAX_ITEMS = 64
MAX_SIDE = 16
MAX_OBJECTS = 160
MAX_TEXT = 120
MAX_CALLS = 400
SHOWN_FRAMES = 24
HIDDEN = (types.ModuleType, types.FunctionType, types.BuiltinFunctionType, type, types.MethodType, types.GenericAlias)


class Enough(BaseException):
    """Out of steps or of room for output. Not an Exception, so that `except Exception` cannot catch it."""


class Output(io.TextIOBase):
    def __init__(self):
        self.parts, self.size = [], 0

    def writable(self):
        return True

    def write(self, s):
        room = MAX_OUT - self.size
        self.parts.append(s[:room])
        self.size += min(len(s), room)
        if len(s) > room:
            raise Enough("output")
        return len(s)

    def text(self):
        return "".join(self.parts)


class Input:
    """input() reads the lines given beside the code, and echoes them as a terminal would."""

    def __init__(self, text, out):
        self.lines, self.out = text.split("\n") if text else [], out

    def __call__(self, prompt=""):
        self.out.write(str(prompt))
        if not self.lines:
            raise EOFError("input() wanted another line, and the Input box has none left")
        line = self.lines.pop(0).rstrip("\r")
        self.out.write(line + "\n")
        return line


# ---------- what the values look like ----------


def short(text, most=MAX_TEXT):
    return text if len(text) <= most else text[: most - 1] + "…"


def is_array(v):
    """A numpy array. numpy is only there when the program asked for it."""
    np = sys.modules.get("numpy")
    return np is not None and isinstance(v, np.ndarray) and v.ndim > 0


def native(v):
    """numpy's own numbers as Python's: np.float64(0.5) is 0.5."""
    return v.item() if type(v).__module__ == "numpy" and getattr(v, "ndim", 1) == 0 and hasattr(v, "item") else v


def shape_of(v):
    return f"({v.shape[0]},)" if v.ndim == 1 else f"({', '.join(map(str, v.shape))})"


def plain(v):
    """A value with no parts, as (kind, text). None for anything that has parts."""
    if v is None:
        return "none", "None"
    v = native(v)
    t = type(v)
    if t is bool:
        return "bool", repr(v)
    if t is int:
        # Python refuses to print integers of more than 4300 digits.
        return "int", short(repr(v), 40) if v.bit_length() < 10_000 else f"{v.bit_length()}-bit number"
    if t is float:
        return "float", format(v, ".6g") if v == v and abs(v) != math.inf and len(repr(v)) > 9 else repr(v)
    if t is complex:
        return "float", repr(v)
    if t is str:
        return "str", short(repr(v))
    if t is bytes:
        return "str", short(repr(v))
    return None


class Book:
    """Gives every object a small number, and keeps one copy of every state it was seen in."""

    def __init__(self):
        self.numbers, self.alive, self.pool, self.where = {}, [], [], {}

    def number(self, v):
        n = self.numbers.get(id(v))
        if n is None:
            n = self.numbers[id(v)] = len(self.alive)
            self.alive.append(v)  # or its id could be given to another object
        return n

    def keep(self, state):
        key = json.dumps(state, ensure_ascii=False, separators=(",", ":"))
        at = self.where.get(key)
        if at is None:
            at = self.where[key] = len(self.pool)
            self.pool.append(key)
        return at

    def value(self, v, queue):
        p = plain(v)
        if p:
            return list(p)
        if isinstance(v, HIDDEN):
            return ["code", f"{getattr(v, '__name__', 'function')}()" if callable(v) else getattr(v, "__name__", "module")]
        n = self.number(v)
        queue.append((n, v))
        return n

    def cell(self, x, queue):
        """A number in an array: four digits tell enough, and the columns stay narrow."""
        x = native(x)
        return ["float", format(x, ".4g")] if type(x) is float and math.isfinite(x) else self.value(x, queue)

    def array(self, v, queue):
        """A row of cells, a table, or for anything larger its shape and range. "s" is the shape."""
        out = {"k": "list", "n": "ndarray", "s": shape_of(v)}
        if v.ndim == 1:
            out["i"] = [self.cell(x, queue) for x in v[:MAX_ITEMS]]
            if len(v) > MAX_ITEMS:
                out["m"] = len(v) - MAX_ITEMS
            return out
        if v.ndim == 2 and 0 < v.shape[0] <= MAX_SIDE and 0 < v.shape[1] <= MAX_SIDE:
            out["i"] = []
            for i in range(v.shape[0]):
                # v[i] is a new object every time it is asked for, so a row goes by its place in the table.
                n = self.numbers.get((id(v), i))
                if n is None:
                    n = self.numbers[id(v), i] = len(self.alive)
                    self.alive.append(None)
                out["i"].append(n)
                queue.append((n, v[i]))
            return out
        words = f"array of shape {shape_of(v)}"
        if v.size and v.dtype.kind in "iufb":
            words += f", from {plain(v.min())[1]} to {plain(v.max())[1]}"
        return {"k": "other", "n": "ndarray", "i": words}

    def describe(self, v, queue):
        """One object with parts: {"k": kind, "n": name of its type, "i": its parts, "m": how many were left out}."""
        name = type(v).__name__
        try:
            if is_array(v):
                return self.array(v, queue)
            if isinstance(v, (list, tuple, collections.deque, set, frozenset, range)):
                kind = "set" if isinstance(v, (set, frozenset)) else "list"
                items = []
                for x in v:
                    if len(items) == MAX_ITEMS:
                        break
                    items.append(self.value(x, queue))
                out = {"k": kind, "n": name, "i": items}
                if hasattr(type(v), "_fields"):
                    out["f"] = list(v._fields)
                if len(v) > len(items):
                    out["m"] = len(v) - len(items)
                return out
            if isinstance(v, dict):
                items = []
                for a, b in v.items():
                    if len(items) == MAX_ITEMS:
                        break
                    items.append([self.value(a, queue), self.value(b, queue)])
                out = {"k": "dict", "n": name, "i": items}
                if len(v) > len(items):
                    out["m"] = len(v) - len(items)
                return out
            if isinstance(v, types.GeneratorType):
                return {"k": "other", "n": "generator", "i": v.__name__}
            attrs = dict(getattr(v, "__dict__", {}))
            for c in type(v).__mro__:
                slots = c.__dict__.get("__slots__", ())
                for s in (slots,) if isinstance(slots, str) else slots:
                    if hasattr(v, s):
                        attrs[s] = getattr(v, s)
            if type(v).__module__ == "__main__" or attrs:
                return {"k": "obj", "n": name, "i": [[a, self.value(b, queue)] for a, b in list(attrs.items())[:MAX_ITEMS] if not a.startswith("__")]}
        except Exception:
            pass
        return {"k": "other", "n": name, "i": short(object.__repr__(v) if type(v).__module__ == "__main__" else safe_repr(v), 60)}


def safe_repr(v, most=60):
    try:
        # A table prints over several lines.
        return short(" ".join(repr(v).split()) if is_array(v) else repr(native(v)), most)
    except BaseException as e:
        return f"<{type(v).__name__}: {type(e).__name__}>"


def brief(v, most=40):
    """repr(), but an object of the student's own class is Node(3) and not its address."""
    c = type(v)
    try:
        if c.__module__ == "__main__" and c.__repr__ is object.__repr__:
            for a in ("val", "value", "data", "key"):
                p = plain(getattr(v, a, v))
                if p:
                    return short(f"{c.__name__}({p[1]})", most)
            return c.__name__
        if c in (list, tuple) and any(type(x).__module__ == "__main__" for x in v[:MAX_ITEMS]):
            return short(("[%s]" if c is list else "(%s)") % ", ".join(brief(x) for x in v[:MAX_ITEMS]), most)
    except Exception:
        pass
    return safe_repr(v, most)


# ---------- which variables point into which lists ----------


def names_in(node):
    """i in a[i], a[i + 1] and a[n - 1 - i]; not the i of a[b[i]]."""
    if isinstance(node, ast.Name):
        return [node.id]
    if isinstance(node, ast.BinOp):
        return names_in(node.left) + names_in(node.right)
    if isinstance(node, ast.UnaryOp):
        return names_in(node.operand)
    if isinstance(node, ast.Slice):
        # a[i:i + k] starts at i, but k is a length and no place.
        ends = [node.lower, node.upper if isinstance(node.upper, ast.Name) or not node.lower else None]
        return [n for part in ends if part for n in names_in(part)]
    return []


def places_in(node):
    """As names_in, but a[i - 1] says "i-1": the place that is read is not i."""
    if isinstance(node, ast.BinOp) and isinstance(node.left, ast.Name) and isinstance(node.op, (ast.Add, ast.Sub)) and isinstance(node.right, ast.Constant) and type(node.right.value) is int:
        return [f"{node.left.id}{'+' if isinstance(node.op, ast.Add) else '-'}{node.right.value}"]
    return names_in(node)


def path_of(node):
    if isinstance(node, ast.Name):
        return node.id
    if isinstance(node, ast.Attribute):
        base = path_of(node.value)
        return base and f"{base}.{node.attr}"
    return None


def own_nodes(scope):
    """Everything in a function's body, except what is inside functions of its own."""
    queue = list(ast.iter_child_nodes(scope))
    while queue:
        n = queue.pop(0)
        yield n
        if not isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef, ast.Lambda)):
            queue.extend(ast.iter_child_nodes(n))


def pointers(tree):
    """For each function: {"nums": [["lo", "mid", "hi"]], "grid": [["r"], ["c"]]}. Keyed by its first line."""
    out = {}
    for scope in ast.walk(tree):
        if not isinstance(scope, (ast.Module, ast.FunctionDef, ast.AsyncFunctionDef)):
            continue
        found = {}

        def add(path, axis, names):
            axes = found.setdefault(path, [[], []])
            for n in names:
                if n not in axes[axis]:
                    axes[axis].append(n)

        middles = {}
        for n in own_nodes(scope):
            if isinstance(n, ast.Subscript):
                inner = n.value
                if isinstance(inner, ast.Subscript) and path_of(inner.value):
                    add(path_of(inner.value), 1, places_in(n.slice))
                elif path_of(inner):
                    if isinstance(n.slice, ast.Tuple) and len(n.slice.elts) == 2:
                        # A numpy table. In a dict keyed by pairs these are no places, and the board draws none there.
                        for axis, part in enumerate(n.slice.elts):
                            add(path_of(inner), axis, places_in(part))
                        continue
                    add(path_of(inner), 0, places_in(n.slice))
            elif isinstance(n, ast.Assign) and len(n.targets) == 1 and isinstance(n.targets[0], ast.Name) and isinstance(n.value, ast.BinOp):
                # mid = (lo + hi) // 2: the ends are places in the same list.
                if isinstance(n.value.op, (ast.FloorDiv, ast.RShift)) or any(isinstance(x, ast.BinOp) and isinstance(x.op, (ast.FloorDiv, ast.RShift)) for x in ast.walk(n.value)):
                    middles[n.targets[0].id] = names_in(n.value)
            elif isinstance(n, ast.For) and isinstance(n.target, ast.Tuple) and isinstance(n.iter, ast.Call) and getattr(n.iter.func, "id", "") == "enumerate" and n.iter.args:
                if path_of(n.iter.args[0]) and isinstance(n.target.elts[0], ast.Name):
                    add(path_of(n.iter.args[0]), 0, [n.target.elts[0].id])
        for axes in found.values():
            for axis in axes:
                for m in [m for m in axis if m in middles]:
                    axis.extend(x for x in middles[m] if x not in axis)
                # a[i] and a[i + 1] in one function: i alone is clearer.
                axis[:] = [x for x in axis if x.isidentifier() or x.replace("+", "-").split("-")[0] not in axis]
        if found:
            first = 0 if isinstance(scope, ast.Module) else min([scope.lineno, *(d.lineno for d in scope.decorator_list)])
            out[str(first)] = found
    return out


def makers(tree):
    """First lines of the __init__ functions that only put their inputs away. Nobody needs to watch those."""
    return {
        f.lineno for f in ast.walk(tree) if isinstance(f, ast.FunctionDef) and f.name == "__init__" and all(
            isinstance(s, ast.Assign) and all(isinstance(t, ast.Attribute) for t in s.targets) and isinstance(s.value, (ast.Name, ast.Constant)) for s in f.body)
    }


# ---------- what a line works out, with the numbers put in ----------


class Unsure(Exception):
    """Not worth showing, or not safe to work out a second time."""


SIMPLE = (int, float, str, bool, type(None))
WORKABLE = 100_000  # numbers in an array that may be worked out a second time
SIGNS = {
    ast.Add: operator.add, ast.Sub: operator.sub, ast.Mult: operator.mul, ast.MatMult: operator.matmul, ast.Pow: operator.pow, ast.Div: operator.truediv, ast.FloorDiv: operator.floordiv, ast.Mod: operator.mod,
    ast.BitAnd: operator.and_, ast.BitOr: operator.or_, ast.BitXor: operator.xor, ast.RShift: operator.rshift,
    ast.Lt: operator.lt, ast.LtE: operator.le, ast.Gt: operator.gt, ast.GtE: operator.ge, ast.Eq: operator.eq, ast.NotEq: operator.ne, ast.Is: operator.is_, ast.IsNot: operator.is_not,
}  # fmt: skip
CALLS = {"len": len, "max": max, "min": min, "abs": abs}


def look_up(node, names):
    """The value of an expression, without running any of the student's own code again."""
    if isinstance(node, ast.Constant):
        return node.value
    if isinstance(node, ast.Name):
        for space in names:
            if node.id in space:
                return native(space[node.id])
        raise Unsure
    if isinstance(node, ast.Attribute):
        base = look_up(node.value, names)
        if is_array(base):
            if node.attr not in ("T", "shape", "size", "ndim"):
                raise Unsure
            return getattr(base, node.attr)
        return native(vars(base)[node.attr])
    if isinstance(node, ast.Subscript) and not isinstance(node.slice, ast.Slice):
        base = look_up(node.value, names)
        if is_array(base):
            at = tuple(look_up(x, names) for x in node.slice.elts) if isinstance(node.slice, ast.Tuple) and not any(isinstance(x, ast.Slice) for x in node.slice.elts) else look_up(node.slice, names)
            if any(type(x) is not int for x in (at if isinstance(at, tuple) else (at,))):
                raise Unsure
            return native(base[at])
        if type(base) not in (list, tuple, str, dict, collections.deque):
            raise Unsure
        at = look_up(node.slice, names)
        if type(at) not in SIMPLE:
            raise Unsure
        return native(base[at])
    if isinstance(node, ast.Call) and isinstance(node.func, ast.Name) and node.func.id in CALLS and not node.keywords:
        args = [look_up(a, names) for a in node.args]
        if node.func.id == "len":
            if type(args[0]) not in (list, tuple, str, dict, set, collections.deque):
                raise Unsure
            return len(args[0])
        if len(args) == 1 and node.func.id != "abs" or any(type(a) not in (int, float, bool) for a in args):
            raise Unsure
        return CALLS[node.func.id](*args)
    if isinstance(node, ast.UnaryOp):
        v = look_up(node.operand, names)
        if isinstance(node.op, ast.Not):
            if type(v) not in (*SIMPLE, list, tuple, dict, set, collections.deque) and type(v).__module__ != "__main__":
                raise Unsure
            return not v
        if type(v) not in (int, float):
            raise Unsure
        return -v if isinstance(node.op, ast.USub) else +v
    if isinstance(node, ast.BinOp):
        a, b = look_up(node.left, names), look_up(node.right, names)
        if is_array(a) or is_array(b):
            if type(node.op) not in SIGNS or any(not is_array(x) and type(x) not in (int, float) or is_array(x) and (x.size > WORKABLE or x.dtype.kind not in "iufb") for x in (a, b)):
                raise Unsure
            if isinstance(node.op, ast.MatMult) and a.size * (b.shape[-1] if b.ndim > 1 else 1) > WORKABLE:
                raise Unsure
            with sys.modules["numpy"].errstate(all="ignore"):
                return native(SIGNS[type(node.op)](a, b))
        if isinstance(node.op, (ast.Pow, ast.MatMult)) and (isinstance(node.op, ast.MatMult) or type(a) not in (int, float) or type(b) not in (int, float) or abs(b) > 64 or abs(a) > 1e6):
            raise Unsure
        if type(node.op) not in SIGNS or type(a) not in (int, float, str) or type(b) not in (int, float, str) or (isinstance(node.op, ast.Mult) and (isinstance(a, str) or isinstance(b, str))):
            raise Unsure
        return SIGNS[type(node.op)](a, b)
    if isinstance(node, ast.Compare):
        a, out = look_up(node.left, names), True
        for op, right in zip(node.ops, node.comparators):
            b = look_up(right, names)
            if isinstance(op, (ast.In, ast.NotIn)):
                if type(b) not in (list, tuple, str, dict, set, collections.deque) or type(a) not in (*SIMPLE, tuple):
                    raise Unsure
                got = (a in b) == isinstance(op, ast.In)
            elif isinstance(op, (ast.Is, ast.IsNot)) or (type(a) in SIMPLE and type(b) in SIMPLE):
                got = SIGNS[type(op)](a, b)
            else:
                raise Unsure
            out = out and got
            a = b
            if not out:
                break
        return out
    if isinstance(node, ast.BoolOp):
        for part in node.values:
            v = look_up(part, names)
            if type(v) not in (*SIMPLE, list, tuple, dict, set, collections.deque) and type(v).__module__ != "__main__":
                raise Unsure
            if bool(v) == isinstance(node.op, ast.Or):
                break
        return v
    raise Unsure


def leaves(node):
    """The parts that stand for a value: a[mid] as a whole, not a and mid."""
    if isinstance(node, (ast.Name, ast.Subscript, ast.Attribute)) or (isinstance(node, ast.Call) and getattr(node.func, "id", "") == "len"):
        yield node
    elif isinstance(node, ast.Call):
        for a in node.args:
            yield from leaves(a)
    elif not isinstance(node, ast.Constant):
        for c in ast.iter_child_nodes(node):
            yield from leaves(c)


def written(v):
    p = plain(v)
    if p:
        return p[1] if len(p[1]) <= 24 else None
    if is_array(v):
        return shape_of(v)
    if type(v) in (list, tuple, set, dict, collections.deque):
        text = safe_repr(list(v) if isinstance(v, collections.deque) else v, 25)
        return text if len(text) <= 24 else None
    return None


class Lines:
    """For each line that decides or works something out: its expression, ready to be shown with values."""

    def __init__(self, tree, code):
        self.at, self.source = {}, code
        # Python stops on such a line once for every item.
        self.inner = {x for n in ast.walk(tree) if isinstance(n, (ast.ListComp, ast.SetComp, ast.DictComp)) for x in range(n.lineno, n.end_lineno + 1)}
        for n in ast.walk(tree):
            expr, kind, to = None, None, None
            if isinstance(n, (ast.If, ast.While)):
                expr, kind = n.test, "if"
            elif isinstance(n, ast.Assign) and len(n.targets) == 1 and not isinstance(n.targets[0], ast.Tuple):
                expr, kind, to = n.value, "set", ast.unparse(n.targets[0])
            elif isinstance(n, ast.AugAssign):
                expr, kind, to = ast.copy_location(ast.BinOp(n.target, n.op, n.value), n), "add", ast.unparse(n.target)
            elif isinstance(n, ast.Return) and n.value:
                expr, kind = n.value, "give"
            if expr is None or expr.lineno != getattr(expr, "end_lineno", expr.lineno) or isinstance(expr, ast.Constant) or n.lineno in self.at:
                continue
            if kind != "if" and not isinstance(expr, (ast.BinOp, ast.Compare, ast.BoolOp, ast.Call, ast.UnaryOp)):
                continue
            self.at[n.lineno] = (kind, to, expr, list(leaves(expr)))

    def show(self, line, names):
        """{"k": "if", "q": "a[mid] < x", "w": "5 < 7", "r": "True"}"""
        found = self.at.get(line)
        if not found:
            return None
        kind, to, expr, parts = found
        try:
            value = look_up(expr, names)
            result = ("True" if value else "False") if kind == "if" else written(value)
            if result is None:
                return None
            put = {}
            for p in parts:
                try:
                    put[id(p)] = written(look_up(p, names))
                except Exception:
                    put[id(p)] = None  # past an `and` that had already failed
            question = ast.get_source_segment(self.source, expr) or ast.unparse(expr)
        except Exception:
            return None
        try:
            worked = ast.unparse(Put(put).visit(copy.deepcopy(expr, {id(p): Mark(id(p)) for p in parts})))
        except Exception:
            worked = question
        out = {"k": kind, "q": short(question, 90), "r": result}
        if is_array(value):
            out["s"] = 1  # the result is only its shape
        if to:
            out["to"] = to
        if worked != question and len(worked) < 90:
            out["w"] = worked
        return out


class Mark(ast.Name):
    def __init__(self, key):
        super().__init__(id="", ctx=ast.Load())
        self.key = key


class Put(ast.NodeTransformer):
    def __init__(self, values):
        self.values = values

    def visit_Mark(self, node):
        text = self.values[node.key]
        if text is None:
            raise Unsure
        return ast.Name(text, ast.Load())

    def visit_BinOp(self, node):
        node = self.generic_visit(node)
        if isinstance(node.right, ast.Name) and node.right.id.startswith("-"):
            node.right.id = f"({node.right.id})"
        return node


# ---------- running it, line by line ----------


class Recorder:
    def __init__(self, out, most=MAX_STEPS):
        self.lines = None
        self.out, self.most, self.book = out, most, Book()
        self.steps, self.calls, self.stack = [], [], []
        self.failed = None
        self.ids = {}
        self.at, self.again = None, 0

    def frames(self, frame):
        own = []
        while frame:
            if frame.f_code.co_filename == FILE and not self.passing(frame):
                own.append(frame)
            frame = frame.f_back
        return own[::-1]

    @staticmethod
    def passing(frame):
        """Frames a student never wrote as functions: generator expressions, lambdas, class bodies."""
        return frame.f_code.co_name in ("<genexpr>", "<lambda>", "<listcomp>", "<setcomp>", "<dictcomp>") or not (frame.f_code.co_flags & 0x02 or frame.f_code.co_name == "<module>")

    def note(self, event, frame, extra=None):
        if len(self.steps) >= self.most:
            raise Enough("steps")
        queue, heap, shown = [], {}, []
        stack = self.frames(frame)
        for f in stack[-SHOWN_FRAMES:]:
            module = f.f_code.co_name == "<module>"
            names = []
            for n, v in list(f.f_locals.items()):
                if n.startswith("__") or isinstance(v, HIDDEN) or (module and n in self.ours):
                    continue
                names.append([n, self.book.value(v, queue)])
            shown.append(self.book.keep({"n": "" if module else f.f_code.co_name, "id": self.ids.get(id(f), 0), "d": 0 if module else f.f_code.co_firstlineno, "v": names}))
        while queue and len(heap) < MAX_OBJECTS:
            n, v = queue.pop(0)
            if n not in heap:
                heap[n] = self.book.keep(self.book.describe(v, queue))
        step = {"e": event, "l": frame.f_lineno, "f": shown, "h": heap, "o": self.out.size}
        if len(stack) > SHOWN_FRAMES:
            step["deep"] = len(stack) - SHOWN_FRAMES
        if extra:
            step.update(extra)
        self.steps.append(step)
        return step

    ours = frozenset()
    quiet = frozenset()

    def trace(self, frame, event, arg):
        if frame.f_code.co_filename != FILE or self.passing(frame):
            return None
        if event == "call":
            if frame.f_code.co_firstlineno in self.quiet:
                return None
            if frame.f_code.co_name != "<module>":
                self.ids[id(frame)] = len(self.calls) + 1
                args = [[n, brief(frame.f_locals.get(n))] for n in frame.f_code.co_varnames[: frame.f_code.co_argcount] if n in frame.f_locals and n != "self"]
                self.calls.append({"n": frame.f_code.co_name, "a": args, "p": self.stack[-1] if self.stack else 0, "s": len(self.steps)})
                self.stack.append(len(self.calls))
            return self.trace
        if event == "line":
            self.failed = None
            if self.lines and frame.f_lineno in self.lines.inner and self.at == (id(frame), frame.f_lineno):
                self.again += 1
                if self.again > 20_000:
                    raise Enough("steps")
                return self.trace
            self.at = (id(frame), frame.f_lineno)
            worked = self.lines and self.lines.show(frame.f_lineno, (frame.f_locals, frame.f_globals))
            self.note("line", frame, {"c": worked} if worked else None)
        elif event == "exception":
            kind, value, _ = arg
            if kind is not StopIteration and kind is not GeneratorExit and self.failed is not value and not issubclass(kind, Enough):
                self.failed = value
                self.note("error", frame, {"x": f"{kind.__name__}: {short(str(value))}"})
        elif event == "return":
            name = frame.f_code.co_name
            if name != "<module>":
                call = self.stack.pop() if self.stack else 0
                if call:
                    self.calls[call - 1]["t"] = len(self.steps)
                if self.failed is None:
                    queue = []
                    got = self.book.value(arg, queue)
                    self.note("return", frame, {"r": got})
                    heap = self.steps[-1]["h"]
                    while queue and len(heap) < MAX_OBJECTS:
                        n, v = queue.pop(0)
                        if n not in heap:
                            heap[n] = self.book.keep(self.book.describe(v, queue))
                    if call:
                        self.calls[call - 1]["r"] = brief(arg)
                self.ids.pop(id(frame), None)
        return self.trace


HELP = {
    "IndexError": "That position is not in the list. Positions run from 0 to len - 1.",
    "KeyError": "The dictionary has no such key. Use .get(key) or check `key in d` first.",
    "ZeroDivisionError": "Something was divided by zero.",
    "NameError": "Python does not know this name here. Check the spelling, and that the line giving it a value has run.",
    "UnboundLocalError": "The name gets a value somewhere in this function, so Python treats it as local, but it was read before that.",
    "RecursionError": "The function kept calling itself. Check that the base case is reached.",
    "IndentationError": "The spaces at the start of the line do not match the block it belongs to.",
    "TabError": "Tabs and spaces are mixed. Use four spaces everywhere.",
    "EOFError": "The program asked for more input than the Input box holds. Put one line there for each input().",
    "MemoryError": "The program used too much memory.",
    "StopIteration": "next() was called with nothing left.",
}


def help_for(e):
    text = str(e)
    if isinstance(e, SyntaxError) and type(e) is SyntaxError:
        line = (e.text or "").strip()
        if line.split(" ")[0].rstrip(":") in ("if", "while", "for", "def", "class", "else", "elif", "try", "with") and not line.split("#")[0].rstrip().endswith(":"):
            return "A line that opens a block ends with a colon."
        if "was never closed" in text:
            return "A bracket is opened here and never closed."
        if "f-string" not in text and "Perhaps" not in text and "Maybe" not in text:
            return "Python could not read this line. Look for a missing bracket, quote or comma here or on the line above."
    if isinstance(e, ModuleNotFoundError):
        return "Python's own library is here (math, random, collections, heapq, itertools and so on), and numpy. Other packages are not."
    if isinstance(e, AttributeError) and "'NoneType'" in text:
        return "The value is None here. A search may have found nothing, or a function returned nothing."
    if isinstance(e, TypeError):
        if "'NoneType'" in text:
            return "One of the values is None. Often a function has no return on some path."
        if "can only concatenate str" in text or "unsupported operand" in text:
            return "These two types do not go together. Turn one into the other with int() or str()."
        if "positional argument" in text:
            return "The call gives a different number of values than the function takes."
    if isinstance(e, ValueError) and "matmul" in text:
        return "The shapes do not fit. For A @ B, the last size of A has to be the first size of B. Look at A.shape and B.shape."
    if isinstance(e, ValueError) and "could not be broadcast" in text:
        return "These shapes do not go together. From the right, each pair of sizes has to be equal, or one of them 1."
    if isinstance(e, ValueError) and "truth value of an array" in text:
        return "An array holds many answers, and `if` needs one. Use .all() or .any()."
    if isinstance(e, ValueError) and "invalid literal for int" in text:
        return "int() was given text that is not a whole number."
    for c in type(e).__mro__:
        if c.__name__ in HELP:
            return HELP[c.__name__]
    return ""


def problem(e):
    """What went wrong, where, and what it usually means."""
    line = None
    if isinstance(e, SyntaxError) and e.filename == FILE:
        line = e.lineno
    else:
        for f in traceback.extract_tb(e.__traceback__):
            if f.filename == FILE:
                line = f.lineno
    if isinstance(e, RecursionError):
        text = "RecursionError: the function called itself too many times"
    else:
        last = traceback.TracebackException.from_exception(e)
        last.stack.clear()
        said = [s.strip() for s in last.format_exception_only()]
        text = said[-1] if said else type(e).__name__
    return {"line": line, "text": short(text, 300), "help": help_for(e)}


def guarded(name, *rest, **kw):
    """Python's own library only: the browser around it is not the student's to reach."""
    if name.split(".")[0] in ("js", "pyodide", "pyodide_js", "_pyodide", "_pyodide_core", "ctypes", "tracer", "sqlsteps"):
        raise ModuleNotFoundError(f"No module named {name!r}", name=name)
    return builtins.__import__(name, *rest, **kw)


def world(out, text):
    """A fresh __main__ for the student's code."""
    main = types.ModuleType("__main__")
    main.__dict__["__builtins__"] = {**vars(builtins), "input": Input(text, out), "__import__": guarded, "exit": stop, "quit": stop}
    sys.modules["__main__"] = main
    return main.__dict__


def stop(*_):
    raise SystemExit


def compiled(code):
    return compile(code, FILE, "exec", dont_inherit=True)


class Running:
    """Python's own streams and limits, put back afterwards."""

    def __init__(self, out):
        self.out = out

    def __enter__(self):
        self.was = sys.stdout, sys.stderr, sys.getrecursionlimit()
        sys.stdout = sys.stderr = self.out
        sys.setrecursionlimit(700)

    def __exit__(self, *_):
        sys.settrace(None)
        sys.stdout, sys.stderr = self.was[:2]
        sys.setrecursionlimit(self.was[2])


def run(job):
    """The whole program, at full speed."""
    out = Output()
    res = {"ok": True}
    with Running(out):
        try:
            exec(compiled(job["code"]), world(out, job.get("input", "")))
        except SystemExit:
            pass
        except Enough:
            res["cut"] = "output"
        except BaseException as e:
            res.update(ok=False, error=problem(e))
    return {**res, "out": out.text()}


def trace(job):
    """Line by line. With "test", the student's function is called with that test's input."""
    out = Output()
    res = {"ok": True}
    rec = Recorder(out, job.get("most", MAX_STEPS))
    with Running(out):
        try:
            tree = ast.parse(job["code"], FILE)
            res["at"] = pointers(tree)
            rec.lines = Lines(tree, job["code"])
            rec.quiet = makers(tree)
            space = world(out, job.get("input", ""))
            if "test" in job:
                # Defining the functions is not worth watching: start at the call.
                exec(compiled(job["code"]), space)
                out.parts, out.size = [], 0
                call = caller(space, job["spec"], job["test"])
                sys.settrace(rec.trace)
                got = call()
                sys.settrace(None)
                res["result"] = show(got)
            else:
                sys.settrace(rec.trace)
                exec(compiled(job["code"]), space)
                sys.settrace(None)
        except SystemExit:
            sys.settrace(None)
        except Enough as e:
            sys.settrace(None)
            res["cut"] = str(e)
        except BaseException as e:
            sys.settrace(None)
            res.update(ok=False, error=problem(e))
    if rec.steps and not res.get("cut") and res["ok"] and "test" not in job:
        last = rec.steps[-1]
        # The last line has run too: show what it left behind.
        main = types.SimpleNamespace(f_code=compiled(""), f_back=None, f_lineno=last["l"], f_locals={k: v for k, v in space.items()})
        rec.most += 1
        rec.note("end", main)
    return {**res, "out": out.text(), "steps": rec.steps, "pool": rec.book.pool, "calls": rec.calls[:MAX_CALLS], "callCount": len(rec.calls)}


# ---------- practice problems ----------


def build(v, space):
    """Test data as the student's function gets it: {"list": [1, 2]} becomes linked nodes, {"tree": [1, None, 2]} a tree."""
    if isinstance(v, dict) and len(v) == 1:
        if "list" in v:
            head = None
            for x in reversed(v["list"]):
                head = space["Node"](x, head)
            return head
        if "cycle" in v:
            values, back = v["cycle"]
            nodes = [space["Node"](x) for x in values]
            for a, b in zip(nodes, nodes[1:]):
                a.next = b
            if nodes and back >= 0:
                nodes[-1].next = nodes[back]
            return nodes[0] if nodes else None
        if "tree" in v:
            values = list(v["tree"])
            if not values or values[0] is None:
                return None
            root = space["Node"](values.pop(0))
            queue = collections.deque([root])
            while values:
                at = queue.popleft()
                for side in ("left", "right"):
                    if values:
                        x = values.pop(0)
                        if x is not None:
                            node = space["Node"](x)
                            setattr(at, side, node)
                            queue.append(node)
            return root
        if "pairs" in v:  # a dictionary whose keys are not text
            return {(tuple(k) if isinstance(k, list) else k): build(x, space) for k, x in v["pairs"]}
    if isinstance(v, list):
        return [build(x, space) for x in v]
    if isinstance(v, dict):
        return {k: build(x, space) for k, x in v.items()}
    return v


def flat(v, like, depth=0):
    """What the function gave back, in the form the expected answer is written in."""
    v = v.tolist() if is_array(v) else native(v)
    if isinstance(like, dict) and len(like) == 1:
        if "list" in like:
            out, seen = [], 0
            while v is not None and seen < 2000:
                out.append(v.val)
                v, seen = v.next, seen + 1
            return {"list": out}
        if "tree" in like:
            out, queue = [], collections.deque([v])
            while queue and len(out) < 2000:
                n = queue.popleft()
                out.append(None if n is None else n.val)
                if n is not None:
                    queue.extend((n.left, n.right))
            while out and out[-1] is None:
                out.pop()
            return {"tree": out}
        if "pairs" in like:
            return {"pairs": sorted(([list(k) if isinstance(k, tuple) else k, flat(x, None)] for k, x in v.items()), key=repr)} if isinstance(v, dict) else v
    if isinstance(v, (tuple, collections.deque)):
        v = list(v)
    if isinstance(v, (set, frozenset)):
        v = sorted(v, key=lambda x: (str(type(x)), x))
    if isinstance(v, list):
        return [flat(x, like[i] if isinstance(like, list) and i < len(like) else None) for i, x in enumerate(v)]
    if isinstance(v, dict):
        return {str(k): flat(x, like.get(str(k)) if isinstance(like, dict) else None) for k, x in v.items()}
    return v


def same(a, b, spec):
    if isinstance(a, bool) or isinstance(b, bool):
        return a is b
    if isinstance(a, float) or isinstance(b, float):
        if not isinstance(a, (int, float)) or not isinstance(b, (int, float)):
            return False
        return math.isclose(a, b, rel_tol=spec.get("near", 1e-6), abs_tol=spec.get("near", 1e-6))
    if isinstance(a, list) and isinstance(b, list):
        return len(a) == len(b) and all(same(x, y, spec) for x, y in zip(a, b))
    if isinstance(a, dict) and isinstance(b, dict):
        return a.keys() == b.keys() and all(same(a[k], b[k], spec) for k in a)
    return type(a) is type(b) and a == b


def any_order(v):
    return sorted((any_order(x) for x in v), key=repr) if isinstance(v, list) else v


def caller(space, spec, test):
    """A function with no inputs that does what this test asks."""
    if "cls" in spec:
        make = space.get(spec["cls"])
        if not isinstance(make, type):
            raise Missing(f"The tests look for a class called {spec['cls']}.")

        def drive():
            thing = make(*copy.deepcopy(test["args"]))
            return [getattr(thing, op)(*args) for op, *args in copy.deepcopy(test["ops"])]

        return drive
    fn = space.get(spec["fn"])
    if not callable(fn):
        raise Missing(f"The tests look for a function called {spec['fn']}.")
    args = build(copy.deepcopy(test["args"]), space)

    def call():
        got = fn(*args)
        return args[spec["changes"]] if "changes" in spec else got

    return call


class Missing(Exception):
    pass


def show(v):
    """A value as a student would write it. Linked nodes as an arrow chain."""
    if hasattr(v, "next") and hasattr(v, "val"):
        out = []
        while v is not None and len(out) < 30:
            out.append(safe_repr(v.val))
            v = v.next
        return " → ".join([*out, "None" if v is None else "…"])
    if hasattr(v, "left") and hasattr(v, "right") and hasattr(v, "val"):
        return "tree " + safe_repr(flat(v, {"tree": []})["tree"], 200)
    return safe_repr(v, 300)


def test(job, tell):
    """Every test in turn. `tell` is called as each one starts, so a loop that never ends can be named."""
    spec, results = job["spec"], []
    for n, t in enumerate(job["tests"]):
        tell(n)
        out = Output()
        one = {"ok": False}
        with Running(out):
            try:
                # Afresh each time, so nothing one test leaves behind reaches the next.
                space = world(out, "")
                exec(compiled(job["code"]), space)
                out.parts, out.size = [], 0
                got = caller(space, spec, t)()
                one["got"] = show(got)
                want, have = t["out"], flat(got, t["out"])
                if "check" in spec:
                    one["ok"] = bool(eval(spec["check"], {"got": have, "args": t["args"], "want": want}))
                else:
                    one["ok"] = same(any_order(have), any_order(want), spec) if spec.get("unordered") else same(have, want, spec)
                if not one["ok"] and got is None and want is not None:
                    one["note"] = "It gave back None. Is there a return on every path?"
            except Missing as e:
                one["error"] = {"line": None, "text": str(e), "help": "Keep the name that the starting code had."}
            except Enough:
                one["note"] = "It printed too much, so it was stopped."
            except BaseException as e:
                one["error"] = problem(e)
        if out.size:
            one["out"] = short(out.text(), 2000)
        results.append(one)
        # A mistake in the code itself is the same for every test.
        if one.get("error") and one["error"]["text"].startswith(("SyntaxError", "IndentationError", "TabError")):
            break
    return {"results": results}


# ---------- how the work grows ----------


class Meter(ast.NodeTransformer):
    """Counts the work that hides in one line: `x in list`, sorted(), slices, list.pop(0) and the like."""

    def call(self, name, node, *args):
        return ast.copy_location(ast.Call(ast.Name(name, ast.Load()), list(args), []), node)

    def visit_Call(self, node):
        self.generic_visit(node)
        if isinstance(node.func, ast.Name) and node.func.id == "super":
            return node
        node.args.insert(0, node.func)
        node.func = ast.copy_location(ast.Name("_m_call", ast.Load()), node)
        return node

    def visit_Compare(self, node):
        self.generic_visit(node)
        if len(node.ops) == 1 and isinstance(node.ops[0], (ast.In, ast.NotIn)):
            node.comparators[0] = self.call("_m_look", node, node.comparators[0])
        return node

    def visit_Subscript(self, node):
        self.generic_visit(node)
        return self.call("_m_made", node, node) if isinstance(node.slice, ast.Slice) and isinstance(node.ctx, ast.Load) else node

    def visit_BinOp(self, node):
        self.generic_visit(node)
        return self.call("_m_made", node, node) if isinstance(node.op, (ast.Add, ast.Mult)) else node


WHOLE = {"list", "tuple", "set", "frozenset", "dict", "sum", "min", "max", "any", "all", "sorted", "Counter", "deque", "heapify", "deepcopy", "copy", "join", "extend", "update", "index", "count", "remove", "reverse", "sort", "insert", "str", "bytearray", "nsmallest", "nlargest"}
SEQ = (list, tuple, str, collections.deque, bytes)


def metered(tree):
    work = [0]

    def call(f, *args, **kw):
        name = getattr(f, "__name__", "")
        if name in WHOLE and (getattr(f, "__code__", None) is None or getattr(f, "__module__", "") in ("heapq", "copy", "collections")):
            owner = getattr(f, "__self__", None)
            size = max((len(x) for x in (owner, *args) if hasattr(x, "__len__") and not isinstance(x, type)), default=1)
            if name == "insert" and args and isinstance(owner, list):
                size = max(len(owner) - args[0], 1) if isinstance(args[0], int) and args[0] >= 0 else 1
            work[0] += size * max(1, int(math.log2(size))) if name in ("sort", "sorted") and size > 1 else size
        elif name == "pop" and isinstance(getattr(f, "__self__", None), list) and args and args[0] != -1:
            work[0] += len(f.__self__)
        elif name in ("heappush", "heappop", "heapreplace", "heappushpop", "insort", "bisect_left", "bisect_right", "bisect") and args:
            work[0] += max(1, int(math.log2(len(args[0]) + 1)))
        return f(*args, **kw)

    def look(where):
        if isinstance(where, SEQ):
            work[0] += len(where)
        return where

    def made(v):
        if isinstance(v, SEQ):
            work[0] += len(v)
        return v

    return ast.fix_missing_locations(Meter().visit(tree)), {"_m_call": call, "_m_look": look, "_m_made": made}, work


def grow(job, tell):
    """Work done for bigger and bigger inputs. `make` is ours: a Python expression of n giving the arguments."""
    points = []
    spec = job["spec"]
    for i, n in enumerate(job["sizes"]):
        tell(i)
        out = Output()
        args = eval(job["make"], {"__builtins__": builtins, "math": math, "n": n})
        tree, tools, work = metered(ast.parse(job["code"], FILE))

        def count(frame, event, _, work=work):
            if frame.f_code.co_filename != FILE:
                return None
            if event == "line":
                work[0] += 1
                if work[0] > job.get("most", 400_000):
                    raise Enough("steps")
            return count

        with Running(out):
            sys.setrecursionlimit(1200)
            try:
                space = world(out, "")
                space.update(tools)
                exec(compile(tree, FILE, "exec"), space)
                call = caller(space, spec, {"args": args} if "cls" not in spec else args)
                work[0] = 0
                sys.settrace(count)
                call()
            except Enough:
                break
            except BaseException as e:
                return {"points": points, "error": problem(e)}
        points.append([n, work[0]])
    return {"points": points}


JOBS = {"run": lambda job, _: run(job), "trace": lambda job, _: trace(job), "test": test, "grow": grow}


def handle(text, tell=lambda n: None):
    job = json.loads(text)
    return json.dumps(JOBS[job["job"]](job, tell), ensure_ascii=False, separators=(",", ":"))
