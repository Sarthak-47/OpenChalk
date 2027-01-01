"""
A student's SQL on small tables of its own, and the steps a database takes for it: FROM and the joins,
WHERE, GROUP BY, HAVING, SELECT, ORDER BY, LIMIT. Each step is a query of its own, made from the parts of
theirs, so the rows shown are what SQLite really has at that point. A part that cannot be taken out on its
own is left out, and the last step is always the real result.
"""

import collections
import re
import sqlite3

SHOWN = 40
MOST = 5000
WORK = 4000  # times SQLite reports back before a query is stopped, every 10,000 of its steps


class Sql(Exception):
    """A mistake in the query: {"text", "help", "line"}."""

    def __init__(self, about):
        super().__init__(about["text"])
        self.about = about


# ---------- reading a query ----------

TOKEN = re.compile(r"(?P<gap>\s+|--[^\n]*|/\*.*?(?:\*/|$))|(?P<str>'(?:[^']|'')*'?)|(?P<name>\"(?:[^\"]|\"\")*\"?|`[^`]*`?|\[[^\]]*\]?)|(?P<word>[^\W\d]\w*)|(?P<num>\d[\w.]*)|(?P<sign>.)", re.S)
AGGREGATES = {"count", "sum", "avg", "min", "max", "total", "group_concat", "string_agg"}


class Tok:
    __slots__ = ("kind", "text", "a", "b", "depth", "up")

    def __init__(self, kind, text, a, b, depth):
        self.kind, self.text, self.a, self.b, self.depth = kind, text, a, b, depth
        self.up = text.upper() if kind == "word" else text


def read(sql):
    out, depth = [], 0
    for m in TOKEN.finditer(sql):
        kind = m.lastgroup
        if kind == "gap":
            continue
        if m.group() == ")":
            depth -= 1
        out.append(Tok(kind, m.group(), m.start(), m.end(), depth))
        if m.group() == "(":
            depth += 1
    return out


def bare(name):
    return name[1:-1] if name[:1] in "\"`[" else name


def statements(sql):
    """[(text, where it starts)], split where SQLite would split it."""
    out, start = [], 0
    for t in read(sql):
        if t.text == ";" and sqlite3.complete_statement(sql[start : t.b]):
            out.append((sql[start : t.a], start))
            start = t.b
    out.append((sql[start:], start))
    return [(s, a) for s, a in out if read(s)]


def commas(sql, toks):
    """The parts between commas that are in no brackets, as token lists."""
    parts = [[]]
    for t in toks:
        if t.text == "," and t.depth == toks[0].depth:
            parts.append([])
        else:
            parts[-1].append(t)
    return [p for p in parts if p]


def cut(sql, toks):
    return sql[toks[0].a : toks[-1].b] if toks else ""


CLAUSES = {"SELECT": "select", "FROM": "from", "WHERE": "where", "GROUP": "group", "HAVING": "having", "WINDOW": "window", "ORDER": "order", "LIMIT": "limit"}
SETS = {"UNION", "INTERSECT", "EXCEPT"}


class Query:
    """One SELECT, or several put together with UNION and the like."""

    def __init__(self, sql):
        self.sql = sql
        toks = read(sql)
        self.ctes, self.recursive, self.prefix = [], False, ""
        if toks and toks[0].up == "WITH":
            main = next((i for i, t in enumerate(toks) if t.depth == 0 and t.up in ("SELECT", "VALUES") and i), None)
            if main is None:
                raise ValueError("no query after WITH")
            head = toks[1:main]
            if head and head[0].up == "RECURSIVE":
                self.recursive, head = True, head[1:]
            for part in commas(sql, head):
                opened = [i for i, t in enumerate(part) if t.text == "(" and t.depth == 0]
                self.ctes.append((bare(part[0].text), part, part[opened[-1] + 1 : -1]))
            self.prefix, toks = sql[: toks[main].a], toks[main:]
        self.arms, self.ops, arm = [], [], []
        for i, t in enumerate(toks):
            if t.depth == 0 and t.up in SETS:
                self.ops.append(t.up + (" ALL" if i + 1 < len(toks) and toks[i + 1].up == "ALL" else ""))
                self.arms.append(arm)
                arm = []
            elif not (t.up == "ALL" and not arm and self.ops):
                arm.append(t)
        self.arms.append(arm)
        self.parts = [self.split(a) for a in self.arms]
        if self.ops:
            # After the last part, ORDER BY and LIMIT are for all of it.
            self.tail = {k: self.parts[-1].pop(k) for k in ("order", "limit") if k in self.parts[-1]}

    @staticmethod
    def split(toks):
        out, now = {}, None
        for t in toks:
            if t.depth == 0 and t.kind == "word" and t.up in CLAUSES:
                now = CLAUSES[t.up]
                out[now] = []
            if now:
                out[now].append(t)
        return out

    def body(self, part, skip=1):
        """The text of a clause without its first word or words."""
        return cut(self.sql, part[skip:])


JOINS = {"JOIN", "NATURAL", "LEFT", "RIGHT", "FULL", "INNER", "CROSS", "OUTER"}


def sources(toks):
    """FROM a JOIN b ON …, c as [(how it is joined, its tokens)]."""
    out, how, now = [], [], []
    for t in toks:
        if t.depth == 0 and (t.text == "," or t.up in JOINS):
            if now:
                out.append((how, now))
                how, now = [], []
            how.append(t)
        else:
            now.append(t)
    return [*out, (how, now)] if now else out


def name_of(toks):
    """What a table in FROM is called: its alias, or its own name."""
    end = next((i for i, t in enumerate(toks) if t.depth == 0 and t.up in ("ON", "USING")), len(toks))
    toks = toks[:end]
    return bare(toks[-1].text) if toks and toks[-1].kind in ("word", "name") else ""


def item(toks):
    """(expression tokens, alias) of one thing in SELECT."""
    for i, t in enumerate(toks):
        if t.depth == toks[0].depth and t.up == "AS" and i + 2 == len(toks):
            return toks[:i], bare(toks[-1].text)
    if len(toks) > 1 and toks[-1].kind in ("word", "name") and (toks[-2].kind in ("word", "num", "str", "name") or toks[-2].text == ")") and toks[-1].up != "END":
        return toks[:-1], bare(toks[-1].text)
    return toks, None


def totals(toks):
    """The COUNT(…), SUM(…) and so on in it. Not those of a query inside it, nor window functions."""
    out, inner = [], None
    for i, t in enumerate(toks):
        if inner is not None:
            if t.depth < inner:
                inner = None
            continue
        if t.up == "SELECT" and i and toks[i - 1].text == "(":
            inner = t.depth
        elif t.kind == "word" and t.text.lower() in AGGREGATES and i + 1 < len(toks) and toks[i + 1].text == "(":
            end = next((j for j in range(i + 2, len(toks)) if toks[j].text == ")" and toks[j].depth == t.depth), None)
            if end is None:
                continue
            after = [x.up for x in toks[end + 1 : end + 2]]
            if after == ["FILTER"]:
                shut = next((j for j in range(end + 3, len(toks)) if toks[j].text == ")" and toks[j].depth == t.depth), end)
                after, end = [x.up for x in toks[shut + 1 : shut + 2]], shut
            several = any(x.text == "," and x.depth == t.depth + 1 for x in toks[i:end])
            if after != ["OVER"] and not (t.text.lower() in ("min", "max") and several):
                out.append(toks[i : end + 1])
    return out


def inline(sql, toks, names):
    """Puts the expression where its alias is used: SQLite allows that, but not in a query where the alias is missing."""
    out, last = [], toks[0].a
    for i, t in enumerate(toks):
        e = names.get(bare(t.text).lower()) if t.kind in ("word", "name") else None
        if e and not (i and toks[i - 1].text == ".") and not (i + 1 < len(toks) and toks[i + 1].text in (".", "(")):
            out += [sql[last : t.a], f"({e})"]
            last = t.b
    return "".join([*out, sql[last : toks[-1].b]])


# ---------- running it ----------


def quoted(name):
    return '"' + name.replace('"', '""') + '"'


def connect(tables):
    db = sqlite3.connect(":memory:", isolation_level=None)
    ticks = [0]

    def tick():
        ticks[0] += 1
        return ticks[0] > WORK

    db.set_progress_handler(tick, 10_000)
    for t in tables or []:
        db.execute(f"CREATE TABLE {quoted(t['name'])} ({', '.join(t['cols'])})")
        if t["rows"]:
            db.executemany(f"INSERT INTO {quoted(t['name'])} VALUES ({', '.join('?' * len(t['rows'][0]))})", t["rows"])
    return db


def rows_of(db, sql):
    cur = db.execute(sql)
    rows = [[x.hex() if isinstance(x, bytes) else x for x in r] for r in cur.fetchmany(MOST)]
    return [d[0] for d in cur.description or []], rows


def line_at(code, at):
    return code.count("\n", 0, at) + 1


def mistake(e, code, start=0):
    """What SQLite says, what it usually means, and the line it is on."""
    text = str(e)
    help_, find = "", None
    if m := re.match(r'near "(.*)": syntax error', text, re.S):
        find = m[1]
        help_ = "SQL could not read on from here. Look just before it: a missing comma or bracket, a word too many, or parts in the wrong order. The order is SELECT, FROM, WHERE, GROUP BY, HAVING, ORDER BY, LIMIT."
    elif m := re.match(r"no such column: (.*)", text):
        find = m[1].split(".")[-1]
        help_ = "No table in FROM has a column of this name. Check the spelling and the letter before the dot. Text goes in 'single quotes'."
    elif m := re.match(r"no such table: (.*)", text):
        find, help_ = m[1], "There is no table of this name. Check the spelling."
    elif m := re.match(r"ambiguous column name: (.*)", text):
        find, help_ = m[1].split(".")[-1], "More than one table has this column. Put the table's name or its short name before it, such as s.id."
    elif m := re.match(r"misuse of aggregate(?: function)?:? (\w+)", text):
        find, help_ = m[1], "WHERE looks at one row at a time, before there are groups. To ask about a group, use HAVING after GROUP BY."
    elif m := re.match(r"misuse of window function (\w+)", text):
        find, help_ = m[1], "Window functions are worked out after WHERE. Put them in a query of their own (WITH or in brackets), and filter outside it."
    elif text.startswith("incomplete input"):
        help_ = "The query stops too early. Is a bracket or a quote still open?"
    elif text == "interrupted":
        text, help_ = "This query was stopped: it would go on for very long.", "A recursive query needs a condition that ends it. Joins without ON multiply every row with every row."
    elif "readonly database" in text:
        text, help_ = "This task is about reading.", "Answer it with one SELECT. The tables stay as they are."
    elif "same number of result columns" in text:
        help_ = "Both sides of UNION, INTERSECT and EXCEPT need the same number of columns."
    elif "no such function" in text:
        help_ = "SQLite does not have this function. It has strftime for dates, substr, length, round, coalesce and || to join text."
    line = line_at(code, start + (read(code[start:])[0].a if read(code[start:]) else 0))
    if find:
        for t in read(code[start:]):
            if bare(t.text).lower() == find.lower():
                line = line_at(code, start + t.a)
                break
    return {"text": text[0].upper() + text[1:], "help": help_, "line": line}


def only_query(code):
    parts = statements(code)
    if not parts:
        raise Sql({"text": "There is no query yet.", "help": "Start with SELECT.", "line": None})
    if len(parts) > 1:
        raise Sql({"text": "Only one query is wanted here.", "help": "Take out what comes after the first semicolon, or the one before it.", "line": line_at(code, parts[1][1] + 1)})
    return parts[0]


# ---------- the steps ----------


def order_words(sql, toks, cols=()):
    """pay DESC, 2 as: pay, largest first, then by name."""
    out = []
    for p in commas(sql, toks):
        b = cut(sql, [t for t in p if t.up not in ("ASC", "DESC")])
        b = cols[int(b) - 1] if b.isdigit() and 0 < int(b) <= len(cols) else b
        out.append(f"{b}, largest first" if any(t.up == "DESC" for t in p) else b)
    return ", then by ".join(out)


def count(n, word="row"):
    return f"{'at least ' if n == MOST else ''}{n} {word}{'' if n == 1 else 's'}"


class Steps:
    def __init__(self, db, code, query, start):
        self.db, self.code, self.query, self.start = db, code, query, start
        self.out = []

    def add(self, title, toks, cols, rows, say, keep=None, groups=None, base=0, over=""):
        where = range(len(rows))
        if len(rows) > SHOWN:
            # What stays matters more than what goes.
            best = [i for i in where if keep and keep[i]][:SHOWN]
            where = sorted([*best, *[i for i in where if not (keep and keep[i])][: SHOWN - len(best)]])
        step = {"title": title, "over": over, "say": say, "cols": cols, "rows": [rows[i] for i in where], "n": len(rows)}
        if keep:
            step["keep"] = [bool(keep[i]) for i in where]
        if groups:
            step["groups"] = [groups[i] for i in where]
        if toks:
            at = self.start + base
            step["lines"] = [line_at(self.code, at + toks[0].a), line_at(self.code, at + toks[-1].b)]
        self.out.append(step)

    def go(self, sql=None, base=0, before="", over="", last=True):
        """The steps of one query. `before` holds the WITH it may use."""
        q = Query(self.query if sql is None else sql)
        prefix = before
        if q.ctes and not before:
            prefix = q.prefix + " "
            for name, toks, inner in q.ctes:
                text = cut(q.sql, inner)
                own = any(t.kind in ("word", "name") and bare(t.text).lower() == name.lower() for t in inner)
                if not own:
                    try:
                        self.go(text, base + inner[0].a, prefix, name, last=False)
                    except (sqlite3.Error, ValueError, IndexError):
                        pass
                cols, rows = rows_of(self.db, f"{prefix} SELECT * FROM {quoted(name)}")
                say = f"{name} begins with its first query. The second one then runs again and again on the rows just found, until it finds no more: {count(len(rows))}." if own else f"{name} is ready, and can be used like a table: {count(len(rows))}."
                self.add(f"WITH {name}", toks, cols, rows, say, base=base)
        if q.ops:
            self.together(q, prefix, base, over)
        else:
            self.single(q, q.parts[0], prefix, base, over)
        return q

    def together(self, q, prefix, base, over):
        text = ""
        for i, (arm, part) in enumerate(zip(q.arms, q.parts)):
            own = [t for c in part.values() for t in c]
            cols, rows = rows_of(self.db, f"{prefix} {cut(q.sql, own)}")
            self.add(f"Query {i + 1}", own, cols, rows, f"The {'first' if i == 0 else 'next'} query on its own: {count(len(rows))}.", base=base, over=over)
            if not i:
                text = cut(q.sql, own)
                continue
            op = q.ops[i - 1]
            text += f"\n{op} {cut(q.sql, own)}"
            cols, rows = rows_of(self.db, f"{prefix} {text}")
            says = {"UNION": "Both together, and a row that is in both or comes twice is kept once", "UNION ALL": "Both, one after the other, repeats included", "INTERSECT": "Only the rows that are in both", "EXCEPT": "The rows of the first that are not in the second"}
            self.add(op, own, cols, rows, f"{says.get(op, 'Both together')}: {count(len(rows))}.", base=base, over=over)
        self.ending(q, q.tail, f"{prefix} {text}", base, over)

    def ending(self, q, part, text, base, over):
        if "order" in part:
            text += f"\n{cut(q.sql, part['order'])}\n"
            cols, rows = rows_of(self.db, text)
            self.add("ORDER BY", part["order"], cols, rows, f"Sorted by {order_words(q.sql, part['order'][2:], cols)}.", base=base, over=over)
        if "limit" in part:
            had = self.out[-1]["n"]
            text += f"\n{cut(q.sql, part['limit'])}\n"
            cols, rows = rows_of(self.db, text)
            self.add("LIMIT", part["limit"], cols, rows, f"{count(had)} went in, {len(rows)} {'comes' if len(rows) == 1 else 'come'} out.", base=base, over=over)

    def single(self, q, part, prefix, base, over):
        sql, db = q.sql, self.db
        add = lambda *a, **k: self.add(*a, **k, base=base, over=over)  # noqa: E731
        if "select" not in part:
            cols, rows = rows_of(db, f"{prefix} {sql}")
            return add("VALUES", q.arms[0], cols, rows, f"{count(len(rows))}.")
        chosen = part["select"][1:]
        distinct = bool(chosen) and chosen[0].up == "DISTINCT"
        if chosen and chosen[0].up in ("DISTINCT", "ALL"):
            chosen = chosen[1:]
        items = [item(p) for p in commas(sql, chosen)]
        names = {a.lower(): cut(sql, e) for e, a in items if a}

        def attempt(make, toks):
            """The clause as it is, or with the aliases in it written out."""
            for text in (cut(sql, toks), inline(sql, toks, names)) if toks else ("",):
                try:
                    return text, rows_of(db, make(text))
                except sqlite3.Error:
                    pass
            return None, None

        source, heads = "", ["*"]
        if "from" in part:
            heads, size = self.tables(q, part["from"], prefix, add)
            source = f"FROM {q.body(part['from'])}\n"
        where = ""
        if "where" in part:
            cond, got = attempt(lambda c: f"{prefix} SELECT *, ({c}\n) {source}", part["where"][1:])
            if got:
                rows = [r[:-1] for r in got[1]]
                keep = [r[-1] is not None and r[-1] != 0 for r in got[1]]
                empty = sum(r[-1] is None for r in got[1])
                say = f"Each row is asked on its own. {sum(keep)} of {count(len(rows))} {'passes' if sum(keep) == 1 else 'pass'}."
                if empty:
                    say += f" For {count(empty)} the answer is NULL, which does not count as true."
                add("WHERE", part["where"], heads if len(heads) == len(got[0]) - 1 else got[0][:-1], rows, say, keep=keep)
            where = f"WHERE {cut(sql, part['where'][1:])}\n"
        having = part.get("having", [])
        sums = [t for e, _ in items for t in totals(e)] + totals(having) + totals(part.get("order", []))
        group = alone = ""
        if "group" in part:
            keys = []
            for p in commas(sql, part["group"][2:]):
                text = cut(sql, p)
                keys.append(cut(sql, items[int(text) - 1][0]) if text.isdigit() and 0 < int(text) <= len(items) else text)
            group = f"{cut(sql, part['group'])}\n"
            for by in (keys, [names.get(k.lower(), k) for k in keys]):
                try:
                    _, got = rows_of(db, f"{prefix} SELECT *, DENSE_RANK() OVER (ORDER BY {', '.join(by)}) {source}{where} ORDER BY {', '.join(by)}")
                except sqlite3.Error:
                    continue
                n = len({r[-1] for r in got})
                add("GROUP BY", part["group"], heads, [r[:-1] for r in got], f"Rows with the same {' and '.join(keys)} go together: {count(n, 'group')} from {count(len(got))}. From here on, each group is one row.", groups=[r[-1] for r in got])
                keys, alone = by, f"GROUP BY {', '.join(by)}\n"
                break
        elif sums:
            try:
                _, got = rows_of(db, f"{prefix} SELECT * {source}{where}")
                add("One group", part["select"], heads, got, f"There is no GROUP BY, so all {count(len(got))} are one group." if got else "No rows are left. A total over nothing still gives one row.", groups=[1] * len(got) if got else None)
            except sqlite3.Error:
                pass
        if having:
            asked = list(dict.fromkeys(cut(sql, t) for t in [*totals(having), *[x for e, a in items if a and any(bare(t.text).lower() == a.lower() for t in having) for x in totals(e)]]))
            show = [*(keys if group else []), *asked]
            _, got = attempt(lambda c: f"{prefix} SELECT {', '.join([*show, '']) if show else ''}({c}\n) {source}{where}{alone or group}", having[1:])
            if got:
                keep = [bool(r[-1]) for r in got[1]]
                add("HAVING", having, show or got[0][:-1], [r[:-1] for r in got[1]], f"Now each group is asked. {sum(keep)} of {count(len(keep), 'group')} {'stays' if sum(keep) == 1 else 'stay'}.", keep=keep)
        if not group and not sums:
            self.window(part, sql, (f"{prefix} SELECT *", f"{source}{where}"), heads, chosen, add)
        rest = f"{source}{where}{group}{cut(sql, having)}\n{cut(sql, part.get('window', []))}\n"
        picked = f"{cut(sql, chosen)}\n"
        cols, rows = rows_of(db, f"{prefix} SELECT {picked}{rest}")
        each = "group" if group or sums else "row"
        window = any(t.up == "OVER" for t in chosen)
        add("SELECT", part["select"], cols, rows, f"The columns are worked out for each {each}: {count(len(rows))}." + (" OVER adds its column, and every row stays." if window else ""))
        text = f"{prefix} SELECT {picked}{rest}"
        if distinct:
            text = f"{prefix} SELECT DISTINCT {picked}{rest}"
            had = len(rows)
            cols, rows = rows_of(db, text)
            add("DISTINCT", part["select"], cols, rows, f"{count(had - len(rows), 'repeated row')} {'goes' if had - len(rows) == 1 else 'go'}." if had > len(rows) else "No row comes twice, so nothing goes.")
        self.ending(q, part, text, base, over)

    def window(self, part, sql, text, heads, chosen, add):
        """What OVER (…) lets each row look at: the rows by partition, in their order."""
        over = [*chosen, *part.get("window", [])]
        for i, t in enumerate(over[:-1]):
            if not (over[i + 1].text == "(" and (t.up == "OVER" or t.up == "AS" and i >= len(chosen))):
                continue
            depth = over[i + 1].depth + 1
            inner = []
            for x in over[i + 2 :]:
                if x.depth < depth:
                    break
                inner.append(x)
            keys, order, now = [], [], None
            for x in inner:
                if x.depth == depth and x.up in ("PARTITION", "ORDER", "ROWS", "RANGE", "GROUPS"):
                    now = {"PARTITION": keys, "ORDER": order}.get(x.up)
                elif now is not None and not (x.up == "BY" and not now):
                    now.append(x)
            by, sort = cut(sql, keys), cut(sql, order)
            if not by and not sort:
                continue
            try:
                _, got = rows_of(self.db, f"{text[0]}, {f'DENSE_RANK() OVER (ORDER BY {by})' if by else 1} {text[1]} ORDER BY {', '.join(x for x in (by, sort) if x)}")
            except sqlite3.Error:
                return
            say = (f"Each row will look at the rows with the same {by}" if by else "Each row will look at the others") + (f", sorted by {order_words(sql, order)}." if sort else ".")
            add("OVER", over[i : i + 3 + len(inner)], heads, [r[:-1] for r in got], say, groups=[r[-1] for r in got] if by else None)
            return

    def tables(self, q, toks, prefix, add):
        """FROM, one table at a time."""
        heads, text, size = [], "", 0
        for how, own in sources(toks[1:]):
            kind = " ".join(t.up for t in how)
            word = cut(q.sql, own)
            text = f"{text}{', ' if kind == ',' else f' {kind} ' if kind else ''}{word}\n"
            cols, rows = rows_of(self.db, f"{prefix} SELECT * FROM {text}")
            end = next((i for i, t in enumerate(own) if t.depth == 0 and t.up in ("ON", "USING")), len(own))
            mine, theirs = rows_of(self.db, f"{prefix} SELECT * FROM {cut(q.sql, own[:end])}")
            name = name_of(own)
            heads = [*heads, *[f"{name}.{c}" if name else c for c in mine]]
            if len(heads) != len(cols):
                heads = cols  # USING and NATURAL join two columns into one
            if not how:
                say = f"Start with every row of {name}: {count(len(rows))}." if own[0].text != "(" else f"The query in brackets is worked out first: {count(len(rows))}."
                shown = mine
            else:
                shown = heads
                if end == len(own) and "NATURAL" not in kind:
                    say = f"Every row so far with every row of {name}: {size} × {len(theirs)} = {count(len(rows))}."
                else:
                    say = f"Each row is put next to the rows of {name} that fit: {count(len(rows))}."
                    if "LEFT" in kind or "FULL" in kind:
                        say += " A row that fits none stays, with NULL."
                    elif "RIGHT" not in kind:
                        say += " A row that fits none is gone."
            size = len(rows)
            add(kind if how and kind != "," else f"FROM, and {name}" if how else "FROM", [*how, *own] if how else toks[: 1 + len(own)], shown, rows, say)
        if len(sources(toks[1:])) == 1:
            heads = [h.split(".", 1)[-1] for h in heads]
        return heads, size


def steps(job, tell):
    code = job["code"]
    db = connect(job.get("tables"))
    try:
        if job.get("tables") is not None:
            text, start = only_query(code)
            db.execute("PRAGMA query_only = ON")
        else:
            # A script: everything up to its last query, then that one in steps.
            parts = statements(code)
            asks = [i for i, (s, _) in enumerate(parts) if read(s)[0].up in ("SELECT", "WITH", "VALUES")]
            if not asks:
                return {"steps": [], "error": {"text": "There is no SELECT to watch.", "help": "Make the tables first, then end with a query.", "line": None}}
            for s, at in parts[: asks[-1]]:
                try:
                    db.execute(s).fetchall()
                except sqlite3.Error as e:
                    return {"steps": [], "error": mistake(e, code, at)}
            text, start = parts[asks[-1]]
        try:
            cols, rows = rows_of(db, text)
        except (sqlite3.Error, sqlite3.Warning) as e:
            return {"steps": [], "error": mistake(e, code, start)}
        s = Steps(db, code, text, start)
        try:
            s.go()
        except (sqlite3.Error, ValueError, IndexError, StopIteration):
            pass
        if not s.out or s.out[-1]["rows"] != rows[:SHOWN] or s.out[-1]["n"] != len(rows):
            s.add("Result", None, cols, rows, f"The result: {count(len(rows))}.")
        return {"steps": s.out}
    except Sql as e:
        return {"steps": [], "error": e.about}
    finally:
        db.close()


# ---------- tests and free scripts ----------


def value(x):
    """5 and 5.0 are the same answer, and so are two decimals that differ by rounding."""
    if isinstance(x, bool):
        return int(x)
    return float(f"{x:.9g}") if isinstance(x, (int, float)) else x


def loose(db, code):
    """Columns that stand in SELECT beside a total, but are neither grouped nor inside one. SQLite takes any row; others refuse."""
    try:
        q = Query(code)
    except (ValueError, IndexError):
        return None
    keyed = {c[1].lower() for (t,) in db.execute("SELECT name FROM sqlite_master WHERE type = 'table'").fetchall() for c in db.execute(f"PRAGMA table_info({quoted(t)})").fetchall() if c[5]}
    for part in q.parts:
        if "select" not in part:
            continue
        items = [item(p) for p in commas(q.sql, part["select"][1:])]
        if not ("group" in part or any(totals(e) for e, _ in items)):
            continue
        by = commas(q.sql, part["group"][2:]) if "group" in part else []
        last = {bare(p[-1].text).lower() for p in by}
        if last & keyed or any(cut(q.sql, p).isdigit() for p in by):
            continue
        for e, a in items:
            plain = [t for t in e if t.up not in ("DISTINCT", "ALL")]
            if len(plain) in (1, 3) and plain[-1].kind in ("word", "name") and (len(plain) == 1 or plain[1].text == ".") and bare(plain[-1].text).lower() not in last and (a or "").lower() not in last and plain[-1].up not in ("NULL", "TRUE", "FALSE"):
                return cut(q.sql, plain)
    return None


def test(job, tell):
    """The query on each set of tables, next to what should come out."""
    code, results = job["code"], []
    for n, case in enumerate(job["sets"]):
        tell(n)
        want = case["out"]
        db = connect(case["tables"])
        try:
            text, start = only_query(code)
            db.execute("PRAGMA query_only = ON")
            try:
                cols, rows = rows_of(db, text)
            except (sqlite3.Error, sqlite3.Warning) as e:
                raise Sql(mistake(e, code, start))
            one = {"cols": cols, "rows": rows[:SHOWN], "n": len(rows)}
            have, need = [tuple(map(value, r)) for r in rows], [tuple(map(value, r)) for r in want]
            a, b = collections.Counter(have), collections.Counter(need)
            one["ok"] = have == need if job.get("ordered") else a == b
            if not one["ok"]:
                extra, missing = a - b, b - a
                if rows and want and len(rows[0]) != len(want[0]):
                    one["note"] = f"It gives {count(len(rows[0]), 'column')}, and the task asks for {len(want[0])}: {', '.join(job['cols'])}."
                elif a == b:
                    one["note"] = "The rows are right, but not in the order the task asks for."
                elif set(a) == set(b):
                    one["note"] = "The right rows are there, but some come too often." if sum(a.values()) > sum(b.values()) else "The right rows are there, but some should come more than once."
                elif rows and want and sorted(map(repr, have[0])) == sorted(map(repr, need[0])) and have[0] != need[0]:
                    one["note"] = f"The columns are in another order. The task asks for {', '.join(job['cols'])}."
                marks = []
                for r in have[:SHOWN]:
                    marks.append(extra[r] > 0)
                    extra[r] -= 1
                one["extra"] = marks
                lost = []
                for r in need:
                    lost.append(missing[r] > 0)
                    missing[r] -= 1
                one["missing"] = lost
            elif n == 0 and (name := loose(db, text)):
                one["warn"] = name
            results.append(one)
        except Sql as e:
            results.append({"ok": False, "error": e.about})
            break  # the same mistake everywhere
        finally:
            db.close()
    return {"results": results}


def run(job, tell):
    """A script of one's own: what each query in it gives, and the tables it leaves."""
    code, out = job["code"], []
    db = connect(None)
    error = None
    for text, start in statements(code):
        try:
            cols, rows = rows_of(db, text)
        except (sqlite3.Error, sqlite3.Warning) as e:
            error = mistake(e, code, start)
            break
        if cols:
            out.append({"line": line_at(code, start + read(text)[0].a), "cols": cols, "rows": rows[:SHOWN], "n": len(rows)})
    tables = []
    for (name,) in db.execute("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").fetchall()[:12]:
        cols, rows = rows_of(db, f"SELECT * FROM {quoted(name)}")
        tables.append({"name": name, "cols": cols, "rows": rows[:SHOWN], "n": len(rows)})
    db.close()
    return {"ok": error is None, "results": out[-12:], "tables": tables, **({"error": error} if error else {})}


JOBS = {"sql-test": test, "sql-steps": steps, "sql-run": run}
