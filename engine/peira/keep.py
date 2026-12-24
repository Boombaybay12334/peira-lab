"""Moments from the laptop: a page in the reader, a web page, a second of a video."""
from __future__ import annotations
import base64, re
from datetime import timedelta
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit
from . import captions as cap
from .catcher import jpeg
from .config import now, read_json, write_atomic
from .library import Library
from .ocr import open_picture
from .store import Lab, new_id, when
import json

NOISE = re.compile(r"^(utm_|fbclid|gclid|si$|feature$|t$|start$|ab_channel|pp$|ref$)", re.I)


def plain_url(url: str) -> str:
    """The address without tracking and without the time, so one lesson is one thing."""
    u = urlsplit(url)
    if u.scheme not in ("http", "https") or not u.hostname: raise ValueError("This isn't a web address.")
    return urlunsplit((u.scheme, u.netloc.lower(), u.path.rstrip("/") or "/", urlencode([(k, v) for k, v in parse_qsl(u.query) if not NOISE.match(k)]), ""))


def picture(lab: Lab, data_url: str | None, id: str) -> str | None:
    if not data_url: return None
    m = re.match(r"data:image/(?:png|jpe?g|webp);base64,", data_url)
    if not m: raise ValueError("The picture isn't in a form the Lab can read.")
    raw = base64.b64decode(data_url[m.end():]); return lab.save_capture(id, jpeg(open_picture(raw), raw))


class Keeper:
    def __init__(self, lab: Lab, lib: Library): self.lab, self.lib = lab, lib

    def page(self, doc, page, selection=None, caption=""):
        self.lib._check(doc, page); d = self.lib.get(doc); t = self.lab.trail_for(doc, d["title"], "book")["slug"]; id = new_id("e")
        twin = next((e for e in self.lab.events(trail=t, doc=doc, since=now() - timedelta(minutes=30), kinds=("kept",)) if e["source"]["page"] == page), None)
        sel = [" ".join(selection.split())[:1500]] if selection and selection.strip() else []
        if twin: return self.lab.change(twin["id"], marks=list(dict.fromkeys(twin["marks"] + sel)), caption="\n".join(x for x in (twin["caption"], (caption or "").strip()) if x))
        import io; b = io.BytesIO(); self.lib.render(doc, page, 1100).save(b, "JPEG", quality=84)
        return self.lab.add(t, "kept", {"type": "pdf", "doc": doc, "title": d["title"], "page": page, "from": "laptop"}, capture=self.lab.save_capture(id, b.getvalue()),
                            text=self.lib.text(doc, page), marks=sel, caption=caption or "", id=id)

    def read(self, doc, page, seconds):
        """Pages read one after the other become one line: pages 278 to 284."""
        self.lib._check(doc, page)
        seconds = min(float(seconds), 1800)
        if seconds < 4: return None
        d = self.lib.get(doc); t = self.lab.trail_for(doc, d["title"], "book")["slug"]
        last = next((e for e in self.lab.events(trail=t, doc=doc, since=now() - timedelta(minutes=45), kinds=("read",), newest=True) if not e["likely"]), None)
        if last:
            s = last["source"]; a, b = s["pages"]
            if a - 1 <= page <= b + 2:
                return self.lab.change(last["id"], source={**s, "pages": [min(a, page), max(b, page)], "page": page, "seconds": round(s.get("seconds", 0) + seconds)}, until=now().isoformat(timespec="seconds"))
        return self.lab.add(t, "read", {"type": "pdf", "doc": doc, "title": d["title"], "page": page, "pages": [page, page], "seconds": round(seconds), "from": "laptop"})

    def _web_trail(self, url: str) -> str:
        host = urlsplit(url).hostname.removeprefix("www."); return self.lab.trail_for(f"site:{host}", host, "topic")["slug"]

    def web(self, url, title, text="", selection=None, scroll=0, picture_url=None, caption=""):
        u = plain_url(url); id = new_id("e")
        return self.lab.add(self._web_trail(u), "kept", {"type": "web", "url": u, "title": (title or u)[:300], "from": "laptop"}, text=(text or "")[:60000], caption=caption or "",
                            marks=[" ".join(selection.split())[:1500]] if selection and selection.strip() else [], capture=picture(self.lab, picture_url, id), id=id, scroll=scroll)

    def web_read(self, url, title, text="", scroll=0, seconds=0):
        u = plain_url(url)
        if urlsplit(u).hostname.removeprefix("www.") not in {s.removeprefix("www.") for s in self.lab.settings["sites"]}: raise PermissionError("This site isn't switched on.")
        t = self._web_trail(u)
        last = next((e for e in self.lab.events(trail=t, since=now() - timedelta(hours=6), kinds=("read",), newest=True) if e["source"].get("url") == u), None)
        if last: return self.lab.change(last["id"], scroll=scroll, text=(text or last["text"])[:60000], source={**last["source"], "seconds": round(last["source"].get("seconds", 0) + min(seconds, 1800))})
        return self.lab.add(t, "read", {"type": "web", "url": u, "title": (title or u)[:300], "seconds": round(min(seconds, 1800)), "from": "laptop"}, text=(text or "")[:60000], scroll=scroll)

    def video(self, url, title, second, course=None, duration=None, captions="", picture_url=None, blocked=False, caption=""):
        u = plain_url(url); id = new_id("e"); second = max(0.0, float(second)); title = (title or u)[:300]
        t = self.lab.trail_for(f"course:{course}" if course else f"video:{u}", course or title, "course")
        if u not in t["sources"]:
            t["sources"].append(u); self.lab.save_trail(t)
        text = (captions or "").strip() or cap.around(self.cues(t["slug"], u), second)
        return self.lab.add(t["slug"], "watched", {"type": "video", "url": u, "title": title, "course": course, "second": round(second, 1), "duration": duration, "from": "laptop"},
                            text=text[:20000], capture=picture(self.lab, picture_url, id), id=id, blocked=bool(blocked), caption=caption or "")

    # ---- captions a person uploads
    def cues(self, slug, url) -> list[dict]:
        d = self.lab.root / "trails" / slug / "captions"; idx = read_json(d / "index.json", {})
        return read_json(d / idx[url], []) if url in idx else []

    def add_captions(self, slug: str, raw: bytes, name: str, source: str | None = None) -> dict:
        t = self.lab.trail(slug); cues = cap.parse(raw)
        if not cues: raise ValueError("There are no captions in this file.")
        vids = [e for e in self.lab.events(trail=slug, kinds=("watched",), newest=True)]
        u = plain_url(source) if source else (vids[0]["source"]["url"] if vids else None)
        d = self.lab.root / "trails" / slug / "captions"; f = new_id("c") + ".json"
        write_atomic(d / f, json.dumps(cues, ensure_ascii=False)); write_atomic(d / (new_id("o") + "-" + re.sub(r"[^\w.-]", "_", name)[-80:]), raw)
        n = 0
        if u:
            idx = read_json(d / "index.json", {}); idx[u] = f; write_atomic(d / "index.json", json.dumps(idx, indent=1))
            for e in vids:
                if e["source"]["url"] == u:
                    text = cap.around(cues, e["source"]["second"])
                    if text and len(text) > len(e["text"]): self.lab.change(e["id"], text=text); n += 1
        whole = " ".join(c["text"] for c in cues)
        # The whole transcript is findable too, as one quiet moment.
        self.lab.add(slug, "read", {"type": "video" if u else "note", "url": u, "title": f"Transcript: {name}"[:200], "from": "upload"}, text=whole[:200000], transcript=True)
        return {"cues": len(cues), "matched_events": n}
