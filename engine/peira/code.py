"""Keeping what was run, what broke and what fixed it."""
from __future__ import annotations
import ast, difflib, re
from datetime import timedelta
from .config import now
from .store import Lab

ANSI = re.compile(r"\x1b\[[0-9;?]*[A-Za-z]")
LIMIT = 20000


def tidy(s: str) -> str:
    s = ANSI.sub("", s or "")
    out = []
    for line in s.split("\n"):
        out.append(line.rstrip("\r").rsplit("\r", 1)[-1])  # progress bars redraw one line: keep its last state
    s = "\n".join(out)
    return s if len(s) <= LIMIT else s[:LIMIT // 2] + f"\n… {len(s) - LIMIT} characters left out …\n" + s[-LIMIT // 2:]


def trivial(src: str) -> bool:
    try:
        return not ast.parse(src).body
    except SyntaxError:
        return False


def keep_run(lab: Lab, trail: str, key: str, source: str, output: str, error: str, seconds: float, *, title: str, beside: dict | None = None,
             by: str = "you", files: list[str] | None = None, capture: str | None = None, where: dict | None = None) -> dict:
    """`key` names the thing being run (a cell or a script), so a later success can be tied to the last failure."""
    source, output, error = source.rstrip(), tidy(output), tidy(error)
    past = [e for e in lab.events(trail=trail, since=now() - timedelta(days=30), kinds=("ran", "broke", "fixed"), newest=True, limit=300) if (e.get("code") or {}).get("cell") == key]
    last = past[0] if past else None
    code = {"cell": key, "source": source, "output": output, "error": error, "seconds": round(seconds, 3), "fixes": None, "diff": None, **(where or {})}
    kind = "broke" if error else "ran"
    if not error and last and last["kind"] == "broke":
        kind, before = "fixed", last["code"]["source"]
        code["fixes"] = last["id"]
        code["diff"] = "\n".join(difflib.unified_diff(before.splitlines(), source.splitlines(), "broke", "fixed", lineterm="", n=2)) or "The code is the same: something outside it changed."
    if last and last["kind"] == kind and last["code"]["source"] == source and kind != "fixed":
        # The same thing again: the newest result replaces the old one, the trail doesn't fill with copies.
        return lab.change(last["id"], code=code, capture=capture or last.get("capture"), runs=last.get("runs", 1) + 1)
    src = {"type": "code", "title": title, "from": "laptop"}
    if beside: src |= {k: beside[k] for k in ("doc", "page") if beside.get(k)}
    return lab.add(trail, kind, src, code=code, by=by, capture=capture)


def beside_now(lab: Lab) -> dict | None:
    """The page being read a moment ago, if there is one."""
    for e in lab.events(since=now() - timedelta(hours=1), newest=True, limit=30):
        s = e["source"]
        if s.get("doc") and s.get("page") and not e.get("likely"):
            return {"doc": s["doc"], "page": (s.get("pages") or [0, s["page"]])[1], "trail": e["trail"]}
    return None
