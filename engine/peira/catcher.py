"""Takes in whatever was kept, and works out what it is."""
from __future__ import annotations
import hashlib, io, re, threading, time
from datetime import datetime, timedelta
from pathlib import Path
from PIL import Image
from . import marks, ocr
from .config import iso, now, read_json, write_atomic
from .library import Library
from .match import match, words
from .store import Lab, NotFound, new_id, when
import json

PICTURES = {".jpg", ".jpeg", ".png", ".webp"}
# Samsung writes the app into the name: Screenshot_20260622-121052_Samsung Notes.jpg
SHOT = re.compile(r"^Screenshot[_-](\d{4})-?(\d\d)-?(\d\d)[-_](\d\d)-?(\d\d)-?(\d\d)(?:[-_]\d{1,3})?(?:[_-](.+?))?(?:\(\d+\))?$", re.I)
NEAR = timedelta(hours=3)


def shot_name(name: str) -> tuple[datetime | None, str | None]:
    m = SHOT.match(Path(name).stem.strip())
    if not m:
        return None, None
    try:
        t = datetime(*map(int, m.groups()[:6])).astimezone()
    except ValueError:
        t = None
    return t, (m[7] or "").strip() or None


class Catcher:
    def __init__(self, lab: Lab, lib: Library):
        self.lab, self.lib = lab, lib
        self.tray_file = lab.root / "tray/tray.json"
        self.seen_file = lab.root / ".lab/seen.txt"
        self.seen = set(self.seen_file.read_text().split()) if self.seen_file.exists() else set()
        self.busy = threading.Lock()  # pictures are placed one at a time, in order, so each can lean on the last
        self.skipped: dict[str, int] = {}
        self._watch: threading.Thread | None = None
        self._stop = threading.Event()

    # ---- the tray
    def tray(self) -> list[dict]:
        return read_json(self.tray_file, [])

    def _save_tray(self, items):
        write_atomic(self.tray_file, json.dumps(items, indent=1, ensure_ascii=False)); self.lab.tell(type="tray")

    def tray_item(self, id: str) -> dict:
        for x in self.tray():
            if x["id"] == id: return x
        raise NotFound("That isn't in the tray any more.")

    def _mark_seen(self, sha: str):
        if sha not in self.seen:
            self.seen.add(sha)
            with open(self.seen_file, "a") as f: f.write(sha + "\n")

    def allowed(self, app: str | None) -> bool:
        if self.lab.settings["send_all_apps"] or not app:
            return True
        return app.casefold() in {a.casefold() for a in self.lab.settings["reading_apps"]}

    # ---- a picture arrives
    def picture(self, data: bytes, *, name: str = "", app: str | None = None, taken: datetime | None = None, origin: str = "tab",
                caption: str = "", trail: str | None = None) -> dict:
        """→ {"event": …} or {"tray": …} or {"skipped": reason} or {"again": True}. Never raises for a readable picture."""
        t2, app2 = shot_name(name); app = app or app2; taken = taken or t2 or now()
        if taken > now() + timedelta(minutes=5): taken = now()
        sha = hashlib.sha256(data).hexdigest()
        if not self.allowed(app):
            k = f"{now():%Y-%m-%d}"; self.skipped = {k: self.skipped.get(k, 0) + 1}
            return {"skipped": f"It came from {app}, which isn't one of your reading apps."}
        with self.busy:
            if sha in self.seen:
                return {"again": True}
            shot = ocr.open_picture(data)
            try:
                text = ocr.read(shot, self.lab.settings["ocr_language"])
            except ocr.NoReader as ex:
                r = self._to_tray(data, shot, "", app, taken, str(ex), None, caption, origin)
                self._mark_seen(sha); return r
            near = self.last_place(taken)
            m = match(self.lab, text, near)
            if not (m and m.sure):
                m2 = self._by_picture(shot, near)
                if m2: m = m2
            if m and m.sure:
                e = self._place(m.doc, m.page, shot, data, text, m.coverage, app, taken, origin, caption, trail)
                out = {"event": e}
            elif trail:  # the person said where it goes
                e = self._photo(trail, data, shot, text, app, taken, origin, caption); out = {"event": e}
            else:
                why = "The Lab couldn't read any words in it." if len(words(text)) < 4 else "It isn't from a book or slides in your library."
                out = self._to_tray(data, shot, text, app, taken, why, m, caption, origin)
            self._mark_seen(sha)  # last: if the computer stops before this line, the picture is simply taken in again
            return out

    def words_kept(self, text: str, app: str | None = None, taken: datetime | None = None) -> dict:
        """Words sent without a picture (selected text on the tab)."""
        taken = taken or now()
        with self.busy:
            m = match(self.lab, text, self.last_place(taken))
            if m and (m.sure or m.coverage > 0.85 and m.shared >= 4):
                d = self.lib.get(m.doc); t = self.lab.trail_for(m.doc, d["title"], "book")["slug"]
                e = self.lab.add(t, "kept", {"type": "pdf", "doc": m.doc, "title": d["title"], "page": m.page, "app": app, "from": "tab"}, ts=taken, text=text, marks=[" ".join(text.split())[:600]], confidence=m.coverage)
                return {"placed": True, "title": d["title"], "page": m.page, "event": e["id"]}
            t = self.lab.trail_for("loose", "Loose pages", "topic")["slug"]
            e = self.lab.add(t, "kept", {"type": "note", "title": f"From {app}" if app else "From the tab", "app": app, "from": "tab"}, ts=taken, text=text)
            return {"placed": True, "title": "Loose pages", "page": None, "event": e["id"]}

    def last_place(self, t: datetime) -> tuple[str, int] | None:
        for e in self.lab.events(since=t - NEAR, until=t + timedelta(minutes=2), newest=True, limit=40):
            s = e["source"]
            if s.get("doc") in self.lib.docs and s.get("page") and not e.get("likely"):
                return s["doc"], s["page"]
        return None

    def _by_picture(self, shot: Image.Image, near):
        """Pages without words (handwriting, scans, figures): compare the pictures themselves, on a short list of pages."""
        from .match import Match
        todo: list[tuple[str, int]] = []
        if near:
            n = self.lib.get(near[0])["pages"]
            todo += [(near[0], p) for p in sorted(range(max(1, near[1] - 5), min(n, near[1] + 10) + 1), key=lambda p: abs(p - near[1]))]
        bare = self.lab.db.execute("select doc,n from pages where length(t)<80 limit 60").fetchall()
        todo += [(d, n) for d, n in bare if d in self.lib.docs and (d, n) not in todo]
        if not todo: return None
        s = marks.arr(shot, 900); s = 255 - s if ocr.is_dark(shot) else s
        best = (0, None); second = 0
        for d, p in todo[:75]:
            try:
                M, n = marks.align(marks.arr(self.lib.render(d, p, 900)), s)
            except Exception:
                continue
            if M is not None and n > best[0]: second, best = best[0], (n, (d, p))
            elif n > second: second = n
        if best[0] >= 40 and best[0] > 1.6 * second:
            return Match(best[1][0], best[1][1], 0.5, best[0], True)
        return None

    def _place(self, doc, page, shot, data, text, conf, app, taken, origin, caption, trail=None) -> dict:
        d = self.lib.get(doc)
        t = trail or self.lab.trail_for(doc, d["title"], "book")["slug"]
        found = marks.Marks()
        try:
            found = marks.find(self.lib.render(doc, page, marks.WIDTH), shot, self.lib.words(doc, page, marks.WIDTH), ocr.is_dark(shot))
        except Exception:
            pass  # finding pen marks is a bonus; keeping the moment is not
        twin = next((e for e in self.lab.events(trail=t, doc=doc, since=taken - timedelta(minutes=30), until=taken + timedelta(minutes=30), kinds=("kept",))
                     if e["source"].get("page") == page and not e["by"].startswith("agent")), None)
        if twin:  # the same page twice in one sitting is one moment
            new = {"marks": list(dict.fromkeys(twin["marks"] + found.lines)), "caption": "\n".join(x for x in (twin["caption"], caption.strip()) if x)}
            old = self.lab.inside(twin["capture"]) if twin.get("capture") else None
            new["capture"] = self.lab.save_capture(new_id("c"), jpeg(shot, data), t=taken)
            e = self.lab.change(twin["id"], **new, again=twin.get("again", 0) + 1)
            if old and old.exists(): old.unlink()
            return e
        id = new_id("e")
        cap = self.lab.save_capture(id, jpeg(shot, data), t=taken)
        e = self.lab.add(t, "kept", {"type": "pdf", "doc": doc, "title": d["title"], "page": page, "app": app, "from": origin}, ts=taken,
                         capture=cap, text=text, caption=caption, marks=found.lines, confidence=conf, id=id, writing=found.writing)
        self.fill_gap(e)
        return e

    def fill_gap(self, e: dict):
        """Kept page 278, then page 284 the same evening: the pages between were probably read."""
        s = e["source"]; t = when(e["ts"])
        before = [x for x in self.lab.events(doc=s["doc"], since=t - NEAR, until=t, newest=True, limit=60) if x["id"] != e["id"]]
        known = set()
        for x in before:
            p = x["source"].get("pages") or [x["source"].get("page")] * 2
            if p[0]: known |= set(range(p[0], p[1] + 1))
        last = next((x for x in before if x["kind"] == "kept"), None)
        if not last: return
        a, b = last["source"]["page"], s["page"]
        gap = [p for p in range(a + 1, b) if p not in known]
        if 1 <= len(gap) and b - a <= 40:
            half = when(last["ts"]) + (t - when(last["ts"])) / 2
            self.lab.add(e["trail"], "read", {"type": "pdf", "doc": s["doc"], "title": s["title"], "page": gap[0], "pages": [gap[0], gap[-1]], "from": s.get("from")}, ts=half, likely=True)

    def _photo(self, trail, data, shot, text, app, taken, origin, caption) -> dict:
        id = new_id("e")
        return self.lab.add(trail, "kept", {"type": "photo", "title": self.lab.trail(trail)["title"], "app": app, "from": origin}, ts=taken,
                            capture=self.lab.save_capture(id, jpeg(shot, data), t=taken), text=text, caption=caption, id=id)

    def _to_tray(self, data, shot, text, app, taken, why, guess, caption, origin) -> dict:
        id = new_id("t"); write_atomic(self.lab.root / f"tray/{id}.jpg", jpeg(shot, data))
        near = next(iter(self.lab.events(since=taken - timedelta(minutes=45), until=taken + timedelta(minutes=45), newest=True, limit=1)), None)
        item = {"id": id, "ts": iso(taken), "app": app, "reason": why, "caption": caption, "from": origin, "near": near and near["trail"],
                "guess": {"doc": guess.doc, "page": guess.page, "confidence": guess.coverage} if guess and guess.coverage > 0.15 and guess.shared >= 4 else None}
        # The words are not stored: something private that landed here must not become searchable.
        with self.lab.lock: self._save_tray(self.tray() + [item])
        return {"tray": item}

    def place(self, id: str, *, trail=None, new_trail_title=None, doc=None, page=None, caption=None) -> dict:
        with self.busy:
            it = self.tray_item(id); p = self.lab.root / f"tray/{id}.jpg"; data = p.read_bytes(); shot = ocr.open_picture(data)
            try: text = ocr.read(shot, self.lab.settings["ocr_language"])
            except ocr.NoReader: text = ""
            cap = it.get("caption", "") if caption is None else caption
            if doc and page:
                self.lib._check(doc, page)
                e = self._place(doc, page, shot, data, text, None, it["app"], when(it["ts"]), it.get("from"), cap, trail)
            else:
                t = trail or self.lab.create_trail(new_trail_title or "Loose pages")["slug"]
                e = self._photo(t, data, shot, text, it["app"], when(it["ts"]), it.get("from"), cap)
            self.drop(id)
            return e

    def drop(self, id: str):
        self.tray_item(id)
        with self.lab.lock: self._save_tray([x for x in self.tray() if x["id"] != id])
        (self.lab.root / f"tray/{id}.jpg").unlink(missing_ok=True)

    # ---- watching the screenshots folder
    def watch(self):
        self._stop.clear()
        if not (self._watch and self._watch.is_alive()):
            self._watch = threading.Thread(target=self._loop, name="screenshots", daemon=True); self._watch.start()

    def stop(self):
        self._stop.set()

    def _loop(self):
        """Looks at the chosen folder every two seconds. Plain looking works on every disk and with every sync program."""
        folder, since, sizes = None, 0.0, {}
        state = self.lab.root / ".lab/folder.json"
        while not self._stop.wait(2):
            want = self.lab.settings["screenshots_dir"]
            if want != folder:
                folder, sizes = want, {}
                s = read_json(state, {})
                if s.get("folder") != folder:  # a newly chosen folder: old screenshots are left alone
                    s = {"folder": folder, "since": time.time()}; write_atomic(state, json.dumps(s))
                since = s["since"]
            if not folder: continue
            try:
                self.sweep(Path(folder).expanduser(), since, sizes)
            except Exception as ex:
                self.lab.tell(type="problem", text=str(ex))

    def sweep(self, folder: Path, since: float, sizes: dict):
        done_file = self.lab.root / ".lab/done.txt"
        if not hasattr(self, "_done"):
            self._done = set(done_file.read_text("utf8").splitlines()) if done_file.exists() else set()
        for p in sorted(folder.glob("*"), key=lambda p: p.name):
            if p.suffix.lower() not in PICTURES or p.name.startswith((".", "~")) or p.name in self._done: continue
            st = p.stat()
            if st.st_mtime < since and st.st_ctime < since: continue
            if sizes.get(p.name) != st.st_size or not st.st_size:  # still being copied: look again next time
                sizes[p.name] = st.st_size; continue
            data = p.read_bytes()
            try:
                self.picture(data, name=p.name, origin="tab")
            except Exception as ex:
                if time.time() - st.st_mtime < 60: continue  # perhaps half a file; give it a minute
                n = sizes[("tries", p.name)] = sizes.get(("tries", p.name), 0) + 1
                if n < 3: continue
                # A picture is only ever finished with once it is on a page or in the tray. If neither works, it waits.
                try: shot = ocr.open_picture(data)
                except Exception: self.lab.tell(type="problem", text=f"{p.name} can't be opened as a picture.")
                else:
                    t, app = shot_name(p.name)
                    self._to_tray(data, shot, "", app, t or now(), f"Something went wrong while placing it: {ex}"[:200], None, "", "tab")
            sizes.pop(p.name, None); self._done.add(p.name)
            with open(done_file, "a", encoding="utf8") as f: f.write(p.name + "\n")


def jpeg(im: Image.Image, raw: bytes) -> bytes:
    if raw[:2] == b"\xff\xd8" and len(raw) < 1_500_000: return raw
    if im.width > 1800: im = im.resize((1800, round(im.height * 1800 / im.width)), Image.LANCZOS)
    b = io.BytesIO(); im.save(b, "JPEG", quality=86); return b.getvalue()
