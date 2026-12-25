"""Finding things by half-remembering them: words, meaning, and what the person has touched before."""
from __future__ import annotations
import html, json, re, threading, time
from datetime import datetime
import numpy as np
from .library import Library
from .store import Lab

STOP = set("a an the so it its it's is was are were be been of or to in on at when that this those these by up can could and does do did not with "
           "one other others each them end how what which who whom why where there here about from into for as i me my we our you your he she they "
           "his her their had has have if then than just like some something thing stuff bit part page".split())
MODEL = "BAAI/bge-small-en-v1.5"


class Meaning:
    """A small model that turns text into numbers so that similar meanings land close together. It cannot write."""
    def __init__(self, lab: Lab, lib: Library):
        self.lab, self.lib = lab, lib
        self.model = None; self.status = "off"; self.keys: list[str] = []; self.mat = np.zeros((0, 384), np.float32)
        self.wake = threading.Event(); self._stop = False; self.thread: threading.Thread | None = None

    def cache(self): return self.lab.root / ".lab/model"

    def load(self, download: bool = False):
        try:
            from fastembed import TextEmbedding
        except ImportError:
            self.status = "needs download"; return False
        if not download and not self.cache().exists(): self.status = "needs download"; return False
        try:
            self.model = TextEmbedding(MODEL, cache_dir=str(self.cache()), threads=2, local_files_only=not download)
            return True
        except Exception:
            self.status = "needs download"; return False

    def start(self):
        if not self.lab.settings["meaning_search"]: self.status = "off"; return
        if self.model is None and not self.load(): return
        self.lab.on_event.append(lambda e: self.wake.set())
        self.thread = threading.Thread(target=self._work, name="meaning", daemon=True); self.thread.start()

    def embed(self, texts: list[str]) -> np.ndarray:
        v = np.asarray(list(self.model.embed(texts, batch_size=16)), np.float32)
        return v / np.maximum(np.linalg.norm(v, axis=1, keepdims=True), 1e-9)

    def todo(self, n=64) -> list[tuple[str, str]]:
        db = self.lab.db
        r = db.execute("select 'e:'||f.id, f.t from events_fts f left join vecs v on v.k='e:'||f.id where v.k is null and length(f.t)>15 limit ?", (n,)).fetchall()
        if len(r) < n:
            r += db.execute("select 'p:'||p.doc||':'||p.n, p.t from pages p left join vecs v on v.k='p:'||p.doc||':'||p.n where v.k is null and length(p.t)>80 limit ?", (n - len(r),)).fetchall()
        return r

    def _work(self):
        self.status = "preparing"; self.reload()
        while not self._stop:
            batch = self.todo()
            if not batch:
                if self.status != "ready": self.status = "ready"; self.reload(); self.lab.tell(type="progress", what="meaning", done=True)
                self.wake.wait(20); self.wake.clear(); continue
            vs = self.embed([t[:1800] for _, t in batch])
            with self.lab.lock:
                self.lab.db.executemany("insert or replace into vecs values(?,?)", [(k, v.astype(np.float32).tobytes()) for (k, _), v in zip(batch, vs)])
            self.keys += [k for k, _ in batch]; self.mat = np.vstack([self.mat, vs]) if len(self.mat) else vs

    def reload(self):
        rows = self.lab.db.execute("select k,v from vecs").fetchall()
        self.keys = [k for k, _ in rows]; self.mat = np.stack([np.frombuffer(v, np.float32) for _, v in rows]) if rows else np.zeros((0, 384), np.float32)

    def find(self, q: str, n: int = 40) -> list[tuple[str, float]]:
        if self.model is None or not len(self.mat): return []
        keys, mat = list(self.keys), self.mat
        v = self.embed(["Represent this sentence for searching relevant passages: " + q])[0]
        s = mat[:len(keys)] @ v; top = np.argsort(-s)[:n]
        return [(keys[i], float(s[i])) for i in top if s[i] > 0.5]


class Search:
    def __init__(self, lab: Lab, lib: Library, meaning: Meaning):
        self.lab, self.lib, self.meaning = lab, lib, meaning

    def __call__(self, q: str, trail: str | None = None, since: datetime | None = None, limit: int = 20) -> dict:
        t0 = time.perf_counter(); db = self.lab.db
        toks = re.findall(r"[^\W_]+", q.lower()); keep = [t for t in toks if t not in STOP] or toks
        if not keep: return {"results": [], "took_ms": 0, "layers": []}
        fts = " OR ".join([f'"{t}"' for t in keep[:-1]] + [f'"{keep[-1]}"*' if len(keep[-1]) > 2 else f'"{keep[-1]}"'])
        score: dict[str, float] = {}; why: dict[str, list[str]] = {}
        def give(k, rank, weight, label):
            score[k] = score.get(k, 0) + weight / (20 + rank); why.setdefault(k, [])
            if label not in why[k]: why[k].append(label)
        for r, (i,) in enumerate(db.execute("select id from events_fts where events_fts match ? order by bm25(events_fts) limit 60", (fts,))): give("e:" + i, r, 1.25, "words")
        if not since:
            for r, (d, n) in enumerate(db.execute("select p.doc,p.n from pages_fts f join pages p on p.rowid=f.rowid where pages_fts match ? order by bm25(pages_fts) limit 60", (fts,))): give(f"p:{d}:{n}", r, 1.0, "words")
        layers = ["words"]
        for r, (k, _) in enumerate(self.meaning.find(q)):
            if since and k.startswith("p:"): continue
            give(k, r, 1.15, "meaning")
        if self.meaning.model is not None: layers.append("meaning")
        # What was touched before comes first; a kept moment also stands in for its page.
        kept: dict[tuple, list[tuple]] = {}; quiet = set()  # a whole transcript must not hide the moment inside it
        for id, kind, doc, page, pages, whole in db.execute("select id,kind,doc,page,json_extract(j,'$.source.pages'),json_extract(j,'$.transcript') from events order by ts"):
            if whole: quiet.add(id)
            if doc and page:
                a, b = json.loads(pages) if pages else (page, page)
                for p in range(a, min(b, a + 200) + 1): kept.setdefault((doc, p), []).append((id, kind))
        out: dict[str, float] = {}
        for k, s in score.items():
            if k.startswith("p:"):
                _, d, n = k.split(":"); es = kept.get((d, int(n)), [])
                own = next((i for i, kind in reversed(es) if kind == "kept"), None)
                if own:
                    kk = "e:" + own; out[kk] = max(out.get(kk, 0), s * 1.6, ) + (score.get(kk, 0) * 0.5 if kk in score else 0)
                    why.setdefault(kk, []); why[kk] = list(dict.fromkeys(["you kept this", *why[kk], *why[k]])); continue
                if es: s *= 1.35; why[k].insert(0, "you read this")
                out[k] = max(out.get(k, 0), s)
            else:
                out[k] = max(out.get(k, 0), s * (0.6 if k[2:] in quiet else 1.3))
        if out: layers.append("history")
        res = []
        for k, _ in sorted(out.items(), key=lambda x: -x[1]):
            if len(res) >= limit: break
            if k.startswith("e:"):
                try: e = self.lab.event(k[2:])
                except Exception: continue
                if trail and e["trail"] != trail or since and datetime.fromisoformat(e["ts"]) < since: continue
                s = e["source"]
                res.append({"type": "event", "event": e, "doc": s.get("doc"), "page": s.get("page"), "title": s.get("title") or self.lab.trail(e["trail"])["title"],
                            "snippet_html": snippet(self.lab.searchable(e), keep), "why": why[k], "trail": e["trail"]})
            else:
                _, d, n = k.split(":")
                if d not in self.lib.docs or trail and d not in self.lab.trail(trail).get("sources", []): continue
                r = db.execute("select t from pages where doc=? and n=?", (d, int(n))).fetchone()
                if r: res.append({"type": "page", "doc": d, "page": int(n), "title": self.lib.docs[d]["title"], "snippet_html": snippet(r[0], keep), "why": why[k], "trail": None})
        return {"results": res, "took_ms": round((time.perf_counter() - t0) * 1000, 1), "layers": layers}


    def inside(self, doc: str, q: str, limit: int = 200) -> dict:
        """Every page of one book that has all of these words, in page order."""
        self.lib.get(doc); toks = re.findall(r"[^\W_]+", q.lower())
        if not toks: return {"pages": []}
        fts = " AND ".join([f'"{t}"' for t in toks[:-1]] + [f'"{toks[-1]}"*' if len(toks[-1]) > 2 else f'"{toks[-1]}"'])
        rows = self.lab.db.execute("select p.n,p.t from pages_fts f join pages p on p.rowid=f.rowid where pages_fts match ? and p.doc=? order by p.n limit ?", (fts, doc, limit * 4))
        said = " ".join(q.lower().split()); rows = [(n, t) for n, t in rows]
        exact = [(n, t) for n, t in rows if len(toks) > 1 and said in " ".join(t.lower().split())]
        if exact: rows = exact  # the words together, when the book has them together
        # The index also knows related words ("except" for "exception"). Looking inside one book means these very letters.
        return {"pages": [{"page": n, "snippet_html": snippet(t, toks, 120)} for n, t in rows if all(w in t.lower() for w in toks)][:limit]}


def snippet(t: str, toks: list[str], size: int = 210) -> str:
    t = " ".join(t.split()); stems = [x[:max(3, len(x) - 2)] if len(x) > 4 else x for x in toks]
    rx = re.compile(r"\b(" + "|".join(map(re.escape, sorted(set(stems), key=len, reverse=True))) + r")\w*", re.I)
    hits = [m.start() for m in rx.finditer(t)]
    at = max(hits, key=lambda h: sum(h <= x < h + size for x in hits), default=0)
    a = max(0, at - 40); a = t.rfind(" ", 0, a) + 1 if a else 0
    s = t[a:a + size]; s = s[:s.rfind(" ")] if len(t) > a + size and " " in s else s
    parts, i = [], 0
    for m in rx.finditer(s): parts += [html.escape(s[i:m.start()]), "<mark>", html.escape(m[0]), "</mark>"]; i = m.end()
    return ("… " if a else "") + "".join(parts) + html.escape(s[i:]) + (" …" if a + size < len(t) else "")
