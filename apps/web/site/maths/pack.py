"""Run by build.mjs inside Pyodide, so that the byte-code fits its Python.

Sorts Python's library, SymPy and the engine into two bundles: what the problems
in used.json load, and the rest, which the worker fetches if something asks for it.
"""

import ast
import importlib._bootstrap_external as external
import json
import os
import sys
import zipfile

LIBRARY = next(p for p in sys.path if p.endswith(".zip"))
# Loaded by name or in passing, so the problems do not always show them.
ALWAYS = (
    "encodings/", "_pyodide/", "pyodide/", "importlib/", "collections/", "json/", "re/", "zipfile/", "sysconfig/", "_sysconfigdata",
    "traceback.py", "linecache.py", "tokenize.py", "token.py", "textwrap.py", "zipimport.py", "tarfile.py", "shutil.py", "decimal.py", "fractions.py", "pyodide_js",
)  # fmt: skip


def without_docs(tree):
    """Docstrings become "", not None: SymPy joins some of them when it loads."""
    for node in ast.walk(tree):
        if isinstance(node, (ast.Module, ast.ClassDef, ast.FunctionDef, ast.AsyncFunctionDef)):
            first = node.body[0] if node.body else None
            if isinstance(first, ast.Expr) and isinstance(first.value, ast.Constant) and isinstance(first.value.value, str):
                first.value = ast.copy_location(ast.Constant(""), first.value)
    return tree


def pack(files, out, how):
    with zipfile.ZipFile(out, "w", how) as z:
        for name, data in sorted(files):
            if name.endswith(".py"):
                code = compile(without_docs(ast.parse(data, name)), name, "exec", dont_inherit=True, optimize=0)
                name, data = name + "c", bytes(external._code_to_timestamp_pyc(code, 0, 0))
            info = zipfile.ZipInfo(name, (1980, 1, 1, 0, 0, 0))
            info.compress_type = how
            z.writestr(info, data)


def files_in(base):
    for d, _, names in os.walk(base):
        for n in names:
            path = os.path.join(d, n)
            rel = os.path.relpath(path, base)
            if n.endswith(".py") and "/tests/" not in rel and "/benchmarks/" not in rel:
                with open(path, "rb") as f:
                    yield rel, f.read()


def build(problems):
    sys.path[:0] = ["/engine", "/packages"]
    import bridge

    bridge.warm()
    for p in json.loads(problems):
        bridge.handle(p["job"], json.dumps(p["args"]))
    loaded = {getattr(m, "__file__", None) or "" for m in list(sys.modules.values())}
    with zipfile.ZipFile(LIBRARY) as z:
        library = [(i.filename, z.read(i)) for i in z.infolist() if not i.is_dir()]
    packages = list(files_in("/packages"))

    def needed(name):
        return f"{LIBRARY}/{name}" in loaded or name.startswith(ALWAYS)

    def used(name):
        return f"/packages/{name}" in loaded

    pack([f for f in library if needed(f[0])], "/library.zip", zipfile.ZIP_STORED)
    pack([f for f in packages if used(f[0])] + list(files_in("/engine")), "/app.zip", zipfile.ZIP_STORED)
    pack([f for f in packages if not used(f[0])] + [f for f in library if not needed(f[0])], "/rest.zip", zipfile.ZIP_DEFLATED)
