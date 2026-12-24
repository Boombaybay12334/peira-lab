"""Which page is this a picture of?

Two steps. Search proposes pages that share words; then coverage, the share of the picture's word pairs that
really stand on the page, decides. Coverage is what keeps chats and other private screenshots out: in tests, pages
of books outside the library never passed 0.21 while real matches started at 0.66."""
from __future__ import annotations
import re
from collections import Counter
from dataclasses import dataclass
from .store import Lab

WORD = re.compile(r"[^\W\d_]{2,}", re.U)


def words(t: str) -> list[str]:
    return [w.lower() for w in WORD.findall(t)]


def pairs(w: list[str]) -> set[tuple[str, str]]:
    return set(zip(w, w[1:]))


@dataclass
class Match:
    doc: str
    page: int
    coverage: float
    shared: int
    sure: bool


def match(lab: Lab, text: str, near: tuple[str, int] | None = None, cutoff: float | None = None) -> Match | None:
    """Best page for this text. `near` = the document and page last kept; it breaks ties and helps short snippets."""
    cutoff = cutoff or lab.settings["screenshot_cutoff"]
    w = words(text); mine = pairs(w)
    if len(w) < 4 or not mine:
        return None
    long = [x for x, _ in Counter(sorted(w, key=len, reverse=True)).most_common()]
    terms = sorted(set(long), key=len, reverse=True)[:70]
    q = " OR ".join(f'"{x}"' for x in terms)
    rows = lab.db.execute("select p.doc,p.n,p.t from pages_fts f join pages p on p.rowid=f.rowid where pages_fts match ? order by bm25(pages_fts) limit 30", (q,)).fetchall()
    if near:
        seen = {(d, n) for d, n, _ in rows}
        rows += [r for r in lab.db.execute("select doc,n,t from pages where doc=? and n between ? and ?", (near[0], near[1] - 6, near[1] + 12)) if (r[0], r[1]) not in seen]
    best = None
    for doc, n, t in rows:
        theirs = pairs(words(t)); shared = len(mine & theirs); cov = shared / len(mine)
        bonus = (0.05 + (0.04 if abs(n - near[1]) <= 12 else 0)) if near and near[0] == doc else 0
        if best is None or cov + bonus > best[0]:
            best = (cov + bonus, Match(doc, n, round(cov, 3), shared, False))
    if not best:
        return None
    m = best[1]
    close = near and near[0] == m.doc and abs(m.page - near[1]) <= 12
    enough = 3 if close and m.coverage >= 0.6 else 8 if m.coverage < 0.6 else 6
    m.sure = m.coverage >= cutoff and m.shared >= enough
    return m
