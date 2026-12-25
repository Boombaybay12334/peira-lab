"""Everything kept, as plain files, plus an index that can be thrown away and rebuilt.

Truth: trails/<slug>/events.jsonl, library/library.json, tray/tray.json. Index: .lab/index.db."""
from __future__ import annotations
import json, re, secrets, shutil, sqlite3, threading, unicodedata, zlib
from datetime import datetime, timedelta
from pathlib import Path
from typing import Callable
from .config import Settings, home, iso, now, read_json, write_atomic

SESSION_GAP = timedelta(minutes=45)
KINDS = {"read", "kept", "watched", "ran", "broke", "fixed", "wrote"}


def new_id(prefix: str) -> str:
    return f"{prefix}_{secrets.token_hex(5)}"


def slugify(s: str) -> str:
    s = unicodedata.normalize("NFKD", s)
    s = re.sub(r"[^\w\s-]", "", s, flags=re.U).strip().lower()
    return re.sub(r"[\s_-]+", "-", s)[:60].strip("-") or "trail"


def when(ts: str) -> datetime:
    t = datetime.fromisoformat(ts)
    return t if t.tzinfo else t.astimezone()


class NotFound(Exception):
    pass


class Rows:
    """An answer that has already been read in full."""
    def __init__(self, rows, rowcount, lastrowid): self.rows, self.rowcount, self.lastrowid = rows, rowcount, lastrowid
    def fetchone(self): return self.rows.pop(0) if self.rows else None
    def fetchall(self): r, self.rows = self.rows, []; return r
    def __iter__(self): return iter(self.fetchall())


class Index:
    """One connection, one question at a time. Threads asking the same question at once would otherwise share, and
    spoil, each other's half-read answers."""
    def __init__(self, path: Path):
        self.con = sqlite3.connect(path, check_same_thread=False, isolation_level=None); self.lock = threading.RLock()

    def execute(self, sql: str, args=()) -> Rows:
        with self.lock:
            c = self.con.execute(sql, args); return Rows(c.fetchall(), c.rowcount, c.lastrowid)

    def executemany(self, sql: str, args):
        with self.lock: self.con.executemany(sql, args)

    def executescript(self, sql: str):
        with self.lock: self.con.executescript(sql)

    def close(self):
        with self.lock: self.con.close()


class Lab:
    def __init__(self, root: Path | None = None):
        self.root = Path(root or home())
        for d in ("library/files", "captures", "tray", "trails", "benches", "instruments", "exports", ".lab"):
            (self.root / d).mkdir(parents=True, exist_ok=True)
        self.root.chmod(0o700)  # other accounts on this computer have no business here
        self.settings = Settings(self.root)
        self.lock = threading.RLock()
        self.listeners: list[Callable[[dict], None]] = []
        self.on_event: list[Callable[[dict], None]] = []
        fresh = not (self.root / ".lab/index.db").exists()
        self._open_db()
        if fresh or self.db.execute("select v from meta where k='schema'").fetchone() != ("2",):
            self.rebuild()

    # ---- telling the interface
    def tell(self, **msg):
        for f in list(self.listeners):
            try:
                f(msg)
            except Exception:
                pass

    # ---- index
    def _open_db(self):
        self.db = Index(self.root / ".lab/index.db")
        self.db.execute("pragma journal_mode=wal"); self.db.execute("pragma synchronous=normal")
        self.db.executescript("""
        create table if not exists meta(k text primary key, v text);
        create table if not exists events(id text primary key, ts text, trail text, kind text, doc text, page int, j text);
        create index if not exists ev_trail on events(trail, ts);
        create index if not exists ev_doc on events(doc, page);
        create index if not exists ev_ts on events(ts);
        create virtual table if not exists events_fts using fts5(id unindexed, t, tokenize='porter unicode61 remove_diacritics 2');
        create table if not exists pages(rowid integer primary key, doc text, n int, t text, unique(doc, n));
        create virtual table if not exists pages_fts using fts5(t, content='pages', content_rowid='rowid', tokenize='porter unicode61 remove_diacritics 2');
        create table if not exists vecs(k text primary key, v blob);
        """)

    def rebuild(self):
        """Read every trail file again. Page text is kept: it comes from the originals and is slow to read."""
        with self.lock:
            self.db.execute("begin")
            try:
                self.db.execute("delete from events"); self.db.execute("delete from events_fts")
                for t in self.trail_slugs():
                    for e in self._read_events(t):
                        self._index(e)
                self.db.execute("insert or replace into meta values('schema','2')")
                self.db.execute("commit")
            except BaseException:
                self.db.execute("rollback"); raise

    @staticmethod
    def searchable(e: dict) -> str:
        c, s = e.get("code") or {}, e.get("source") or {}
        return "\n".join(x for x in [e.get("caption"), " ".join(e.get("marks") or []), e.get("text"), s.get("title"),
                                     s.get("course"), c.get("source"), c.get("error"), c.get("output")] if x)

    def _index(self, e: dict):
        s = e.get("source") or {}
        self.db.execute("insert into events values(?,?,?,?,?,?,?) on conflict(id) do update set ts=excluded.ts,trail=excluded.trail,kind=excluded.kind,doc=excluded.doc,page=excluded.page,j=excluded.j",
                        (e["id"], when(e["ts"]).astimezone().isoformat(), e["trail"], e["kind"], s.get("doc"), s.get("page"),
                         json.dumps(e, ensure_ascii=False)))
        row = self.db.execute("select rowid from events where id=?", (e["id"],)).fetchone()[0]  # both tables share row numbers, so finding one finds the other
        self.db.execute("delete from events_fts where rowid=?", (row,))
        if e["kind"] != "read" or e.get("text"):
            self.db.execute("insert into events_fts(rowid,id,t) values(?,?,?)", (row, e["id"], self.searchable(e)))
        self.db.execute("delete from vecs where k=?", ("e:" + e["id"],))

    # ---- trails
    def trail_slugs(self) -> list[str]:
        return sorted(p.parent.name for p in (self.root / "trails").glob("*/trail.json"))

    def trail(self, slug: str) -> dict:
        if not re.fullmatch(r"[\w-]+", slug or ""):
            raise NotFound("There is no such trail.")
        t = read_json(self.root / "trails" / slug / "trail.json", None)
        if t is None:
            raise NotFound("There is no such trail.")
        return t

    def save_trail(self, t: dict):
        write_atomic(self.root / "trails" / t["slug"] / "trail.json", json.dumps(t, indent=2, ensure_ascii=False))
        self.tell(type="trail", trail=t["slug"])

    def create_trail(self, title: str, kind: str = "topic", source: str | None = None) -> dict:
        with self.lock:
            title = " ".join(title.split())[:160] or "Untitled"
            base = slug = slugify(title); n = 2
            while (self.root / "trails" / slug).exists():
                slug = f"{base}-{n}"; n += 1
            t = {"slug": slug, "title": title, "kind": kind if kind in ("book", "course", "topic", "project") else "topic",
                 "created": iso(), "sources": [source] if source else [], "ground": self._fresh_ground()}
            self.save_trail(t)
            (self.root / "trails" / slug / "events.jsonl").touch()
            return t

    def _fresh_ground(self) -> int:
        """The kind of earth used least so far, so neighbouring trails look different."""
        used = [self.ground(self.trail(s)) for s in self.trail_slugs()]
        return min((1, 5, 2, 4, 0, 3), key=used.count)

    @staticmethod
    def ground(t: dict) -> int:
        g = t.get("ground"); return g if g in range(6) else zlib.crc32(t["slug"].encode()) % 6

    def trail_for(self, source: str, title: str, kind: str) -> dict:
        """The trail that already holds this source (a document id, a course, a site), or a new one."""
        with self.lock:
            for s in self.trail_slugs():
                t = self.trail(s)
                if source in t.get("sources", []):
                    return t
            return self.create_trail(title, kind, source)

    def delete_trail(self, slug: str):
        with self.lock:
            self.trail(slug)
            for e in self._read_events(slug):
                self._forget(e)
            shutil.rmtree(self.root / "trails" / slug)
        self.tell(type="trail", trail=slug, deleted=True)

    # ---- events
    def _file(self, slug: str) -> Path:
        return self.root / "trails" / slug / "events.jsonl"

    def _read_events(self, slug: str) -> list[dict]:
        out = []
        p = self._file(slug)
        if p.exists():
            for line in p.read_text("utf8").splitlines():
                try:
                    out.append(json.loads(line))
                except ValueError:
                    continue  # a line cut short by a power loss; everything before it is safe
        return out

    def session_for(self, t: datetime) -> str:
        lo, hi = (t - SESSION_GAP).astimezone().isoformat(), (t + SESSION_GAP).astimezone().isoformat()
        r = self.db.execute("select j from events where ts between ? and ? order by abs(julianday(ts)-julianday(?)) limit 1",
                            (lo, hi, t.astimezone().isoformat())).fetchone()
        return json.loads(r[0])["session"] if r else t.strftime("s_%Y%m%d_%H%M")

    def add(self, trail: str, kind: str, source: dict, *, ts: datetime | None = None, capture: str | None = None, text: str = "",
            caption: str = "", marks: list[str] | None = None, confidence: float | None = None, likely: bool = False,
            by: str = "you", code: dict | None = None, id: str | None = None, **extra) -> dict:
        assert kind in KINDS
        with self.lock:
            self.trail(trail)
            t = ts or now()
            e = {"id": id or new_id("e"), "ts": iso(t), "trail": trail, "kind": kind,
                 "source": {k: v for k, v in source.items() if v is not None}, "capture": capture, "text": text.strip(),
                 "caption": caption.strip(), "marks": marks or [], "confidence": confidence, "likely": likely,
                 "session": self.session_for(t), "by": by, "code": code, **extra}
            p = self._file(trail)
            line = json.dumps(e, ensure_ascii=False) + "\n"
            with open(p, "a+b") as f:
                f.seek(0, 2)
                if f.tell():
                    f.seek(-1, 2)
                    if f.read(1) != b"\n":
                        line = "\n" + line  # the last line was cut short: start a clean one
                f.write(line.encode()); f.flush()
                import os; os.fsync(f.fileno())
            self._index(e)
            self._readable(trail)
        self.tell(type="event", event=e)
        for f in self.on_event:
            f(e)
        return e

    def event(self, id: str) -> dict:
        r = self.db.execute("select j from events where id=?", (id,)).fetchone()
        if not r:
            raise NotFound("That moment is gone.")
        return json.loads(r[0])

    def _rewrite(self, slug: str, events: list[dict]):
        events.sort(key=lambda e: when(e["ts"]))
        write_atomic(self._file(slug), "".join(json.dumps(e, ensure_ascii=False) + "\n" for e in events))
        self._readable(slug)

    def change(self, id: str, **new) -> dict:
        with self.lock:
            e = self.event(id); old = e["trail"]
            if "trail" in new:
                self.trail(new["trail"])
            e.update(new)
            if e["trail"] != old:
                self._rewrite(e["trail"], self._read_events(e["trail"]) + [e])
                self._rewrite(old, [x for x in self._read_events(old) if x["id"] != id])
            else:
                self._rewrite(old, [e if x["id"] == id else x for x in self._read_events(old)])
            self._index(e)
        self.tell(type="event", event=e, changed=True)
        return e

    def _forget(self, e: dict):
        for p in [e.get("capture"), *(e.get("files") or [])]:
            if p and self.inside(p).exists():
                self.inside(p).unlink()
        for q in ("delete from events_fts where rowid=(select rowid from events where id=?)", "delete from events where id=?"):
            self.db.execute(q, (e["id"],))
        self.db.execute("delete from vecs where k=?", ("e:" + e["id"],))

    def delete(self, id: str):
        with self.lock:
            e = self.event(id)
            self._rewrite(e["trail"], [x for x in self._read_events(e["trail"]) if x["id"] != id])
            self._forget(e)
        self.tell(type="event", event={"id": id, "trail": e["trail"]}, deleted=True)

    def events(self, trail: str | None = None, *, doc: str | None = None, since: datetime | None = None, until: datetime | None = None,
               kinds: tuple[str, ...] = (), newest: bool = False, limit: int = 100000) -> list[dict]:
        q, a = ["1=1"], []
        if trail: q.append("trail=?"); a.append(trail)
        if doc: q.append("doc=?"); a.append(doc)
        if since: q.append("julianday(ts)>=julianday(?)"); a.append(since.astimezone().isoformat())
        if until: q.append("julianday(ts)<=julianday(?)"); a.append(until.astimezone().isoformat())
        if kinds: q.append(f"kind in ({','.join('?' * len(kinds))})"); a += kinds
        rows = self.db.execute(f"select j from events where {' and '.join(q)} order by julianday(ts) {'desc' if newest else 'asc'}, rowid limit ?",
                               (*a, limit)).fetchall()
        return [json.loads(r[0]) for r in rows]

    def inside(self, rel: str) -> Path:
        """A path stored in an event, made safe: it can never point outside the Lab folder."""
        p = (self.root / rel).resolve()
        if not p.is_relative_to(self.root.resolve()):
            raise NotFound("That file is not in the Lab.")
        return p

    def save_capture(self, id: str, data: bytes, ext: str = "jpg", t: datetime | None = None) -> str:
        rel = f"captures/{(t or now()):%Y-%m}/{id}.{ext}"
        write_atomic(self.root / rel, data)
        return rel

    # ---- what has been read and kept of each document, for drawing it
    def traces(self) -> dict[str, dict]:
        out: dict[str, dict] = {}
        for doc, page, kind, pages, likely, ts in self.db.execute("select doc,page,kind,json_extract(j,'$.source.pages'),json_extract(j,'$.likely'),ts from events where doc is not null and page is not null order by julianday(ts)"):
            t = out.setdefault(doc, {"kept": set(), "read": [], "likely": [], "at": page, "ts": ts})
            if kind == "read": t["likely" if likely else "read"].append(json.loads(pages) if pages else [page, page])
            else: t["kept"].add(page)
            if not likely: t["at"], t["ts"] = (json.loads(pages)[1] if pages else page), ts
        for t in out.values():
            t["kept"] = sorted(t["kept"]); t["read"], t["likely"] = joined(t["read"]), joined(t["likely"])
        return out

    # ---- the copy a person can read in Obsidian
    def _readable(self, slug: str):
        t = self.trail(slug); out = [f"# {line(t['title'])}\n"]; day = None
        for e in self._read_events(slug):
            w = when(e["ts"]); s = e["source"]
            if w.date() != day:
                day = w.date(); out.append(f"\n## {w:%A %d %B %Y}\n")
            where = f"page {s['page']}" if s.get("page") else clock(s["second"]) if s.get("second") is not None else ""
            pg = s.get("pages")
            head = {"read": f"Read pages {pg[0]} to {pg[1]}" if pg else f"Read {line(s.get('title', ''))}", "kept": f"Kept {where}", "watched": f"Kept at {where}",
                    "ran": "Ran", "broke": "Broke", "fixed": "Fixed", "wrote": "Wrote"}[e["kind"]].strip()
            out.append(f"- **{w:%H:%M}** {head}{' (probably)' if e.get('likely') else ''}" + (f" · {line(s['title'])}" if s.get("title") and s["title"] != t["title"] else ""))
            if e["by"] != "you": out.append(f"    - added by {line(e['by'])}")
            if e["caption"]: out += [f"    - {x if e['by'] == 'you' else line(x)}" for x in e["caption"].splitlines() if x.strip()]
            out += [f"    - > {line(m)}" for m in e["marks"]]
            if e["kind"] == "wrote": out += [f"    - {x if e['by'] == 'you' else line(x)}" for x in e["text"].splitlines() if x.strip()]
            if e.get("capture"): out.append(f"    - ![](../../{e['capture']})")
            if s.get("url"): out.append(f"    - <{s['url']}>")
            if e.get("code"):
                c = e["code"]; fence = "`" * max(3, 1 + max(map(len, re.findall(r"`+", c.get("source") or "")), default=0))
                out.append(f"\n    {fence}python\n" + "\n".join("    " + l for l in (c.get("source") or "").splitlines()[:60]) + f"\n    {fence}\n")
                if c.get("error"): out.append(f"    - Error: {line(c['error'].strip().splitlines()[-1][:200])}")
        write_atomic(self.root / "trails" / slug / "trail.md", "\n".join(out) + "\n")


def line(s: str) -> str:
    """Words from books and web pages, as one harmless line: some Markdown apps run code found in notes."""
    return re.sub(r"([`<\[\]$%|\\])", r"\\\1", " ".join((s or "").split()))


def joined(ranges: list[list[int]]) -> list[list[int]]:
    out: list[list[int]] = []
    for a, b in sorted(ranges):
        if out and a <= out[-1][1] + 1: out[-1][1] = max(out[-1][1], b)
        else: out.append([a, b])
    return out


def clock(sec: float) -> str:
    s = int(sec); h, m = divmod(s // 60, 60)
    return f"{h}:{m:02d}:{s % 60:02d}" if h else f"{m}:{s % 60:02d}"
