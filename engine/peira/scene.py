"""An instrument as one page that needs nothing else: a scene for a PEIRA article.

It follows PEIRA's rules for scenes: one self-contained HTML file, at home in a sealed frame, with a still picture for
phones, a source line and a "guessed" line. The person's Python doesn't travel: the answers it gave are written in."""
from __future__ import annotations
import base64, html, io, json, re
from pathlib import Path
from .config import now, write_atomic
from .instruments import Instruments
from .ocr import open_picture
from .store import Lab, NotFound, slugify

BIGGEST = 20_000_000
FONTS = {"GFS Neohellenic": "gfs-neohellenic-latin-400-normal", "Alegreya": "alegreya-latin-400-normal"}


def words(xs) -> list[str]: return [" ".join(str(x).split())[:400] for x in (xs or []) if str(x).strip()][:200]


class Scenes:
    def __init__(self, lab: Lab, instruments: Instruments, web: Path): self.lab, self.instruments, self.web = lab, instruments, web

    def dir(self, id: str) -> Path:
        d = self.lab.root / "exports" / id
        if not re.fullmatch(r"[\w-]+", id or "") or not (d / "scene.html").is_file(): raise NotFound("That scene isn't there.")
        return d

    def make(self, name: str, state: dict, title: str = "", sources=None, guessed=None, replies=None, theme: str = "dusk", look: dict | None = None) -> dict:
        source = self.instruments.file(name, "index.js").read_text("utf8")
        info = next(i for i in self.instruments.list() if i["name"] == name); title = " ".join((title or info["title"]).split())[:200]
        blank = lambda d: {k: "" if k == "bench" else v for k, v in d.items()}  # what the bench is called is the person's own business
        if info["data"] and "data" not in state: state = {**state, "data": self.instruments.data(name, state)}
        scene = {"title": title, "theme": "day" if theme == "day" else "dusk", "look": {k: str(v)[:80] for k, v in (look or {}).items() if re.fullmatch(r"[a-z]+", k)}, "source": source,
                 "state": {**blank(state), "published": True},
                 "replies": [{"ask": blank(r["ask"]) if isinstance(r.get("ask"), dict) else r.get("ask"), "answer": r.get("answer")} for r in (replies or [])[:200]],
                 "sources": words(sources), "guessed": words(guessed)}
        body = json.dumps(scene, ensure_ascii=False).replace("<", "\\u003c").replace("\u2028", "\\u2028").replace("\u2029", "\\u2029")
        if len(body) > BIGGEST: raise ValueError("This holds too much data for one page in an article. Show less of it, then try again.")
        page = self._page(title, body); d = self.lab.root / "exports" / f"{slugify(title)}-{now():%Y%m%d-%H%M%S}"; n = 2; base = d.name
        while d.exists(): d = d.with_name(f"{base}-{n}"); n += 1
        write_atomic(d / "scene.html", page)
        return {"id": d.name, "path": str(d / "scene.html"), "title": title}

    def _page(self, title: str, body: str) -> str:
        frame = self.web / "instrument-frame.html"
        if not frame.is_file(): raise ValueError("The interface hasn't been built, so there is nothing to put the instrument in.")
        s = frame.read_text("utf8"); faces = ""
        for family, stem in FONTS.items():
            f = next(iter(sorted((self.web / "assets").glob(f"{stem}*.woff2"))), None)
            if f: faces += f'@font-face{{font-family:"{family}";src:url(data:font/woff2;base64,{base64.b64encode(f.read_bytes()).decode()}) format("woff2")}}'
        for a, b in (("bootFrame(window);", "bootScene(window);"), ("img-src data: blob:", "img-src data: blob:; font-src data:"), ("<style>", "<style>" + faces),
                     ("<head>", f'<head><title>{html.escape(title)}</title><meta name="viewport" content="width=device-width,initial-scale=1">'), ("<script>", f'<script type="application/json" id="scene">{body}</script><script>')):
            if a not in s: raise ValueError("The interface and the engine are from different versions. Install the Lab again.")
            i = s.rindex(a) if a == "bootFrame(window);" else s.index(a); s = s[:i] + b + s[i + len(a):]
        return s.replace("<html>", '<html lang="en" class="scene">', 1)

    def still(self, id: str, data_url: str) -> dict:
        d = self.dir(id); m = re.match(r"data:image/png;base64,", data_url or "")
        if not m: raise ValueError("That isn't a picture.")
        im = open_picture(base64.b64decode(data_url[m.end():])); b = io.BytesIO(); im.save(b, "PNG", optimize=False); write_atomic(d / "still.png", b.getvalue())
        return {"path": str(d / "still.png")}
