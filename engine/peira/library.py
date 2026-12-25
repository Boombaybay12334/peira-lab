"""The person's books and slides. Originals stay where they are; the Lab only remembers where that is."""
from __future__ import annotations
import hashlib, io, json, re, threading, unicodedata
from pathlib import Path
import pypdfium2 as pdfium
from PIL import Image
from . import ocr
from .config import iso, read_json, write_atomic
from .store import Lab, NotFound, new_id

PDFIUM = threading.Lock()  # PDFium must only ever be used by one thread at a time


def clean(t: str) -> str:
    t = unicodedata.normalize("NFKC", t).replace("\r", "").replace("\ufffe", "-").replace("\u00ad", "")
    t = re.sub(r"\x02\s*", "", t)  # PDFium's mark for a word cut in two at the end of a line
    t = re.sub(r"[\x00-\x08\x0b-\x1f\x7f]", " ", t)
    return re.sub(r"(\w)-\n(\w)", r"\1\2", t)


class Library:
    def __init__(self, lab: Lab):
        self.lab = lab
        self.path = lab.root / "library/library.json"
        self.docs: dict[str, dict] = {d["id"]: d for d in read_json(self.path, [])}
        self.version = 0
        self._open: dict[str, pdfium.PdfDocument] = {}
        self._stop = False
        self.worker: threading.Thread | None = None

    def save(self):
        write_atomic(self.path, json.dumps(list(self.docs.values()), indent=1, ensure_ascii=False))

    def get(self, id: str) -> dict:
        if id not in self.docs:
            raise NotFound("That document isn't in your library.")
        return self.docs[id]

    def public(self, d: dict) -> dict:
        t = next((s for s in self.lab.trail_slugs() if d["id"] in self.lab.trail(s).get("sources", [])), None)
        return {**{k: d[k] for k in ("id", "title", "pages", "kind", "ready", "progress")}, "problem": d.get("problem"),
                "missing": not Path(d["path"]).exists(), "path": d["path"], "trail": t}

    # ---- adding
    def add(self, path: Path, title: str | None = None) -> tuple[list[dict], list[dict]]:
        path = path.expanduser()
        if not path.exists():
            return [], [{"path": str(path), "why": "There is nothing at this path."}]
        files = sorted(p for p in path.rglob("*") if p.suffix.lower() == ".pdf" and not any(x.startswith(".") for x in p.relative_to(path).parts)) if path.is_dir() else [path]
        added, skipped = [], []
        for f in files:
            try:
                d = self._add_one(f.resolve(), title)
                (added if d.pop("_new") else skipped).append(self.public(d) if "_dup" not in d else {"path": str(f), "why": "Already in your library."})
            except Exception as ex:
                skipped.append({"path": str(f), "why": why_not(ex)})
        if added:
            self.start()
        return added, skipped

    def _add_one(self, f: Path, title: str | None) -> dict:
        if f.suffix.lower() != ".pdf":
            raise ValueError("Only PDF files can be added to the library for now.")
        h = hashlib.sha256()
        with open(f, "rb") as fh:
            for b in iter(lambda: fh.read(1 << 20), b""):
                h.update(b)
        sha = h.hexdigest()
        with self.lab.lock:
            for d in self.docs.values():
                if d["sha256"] == sha:
                    if not Path(d["path"]).exists():  # the file was moved: follow it
                        d["path"] = str(f); self.save()
                    return {**d, "_new": False, "_dup": True}
            with PDFIUM:
                pdf = pdfium.PdfDocument(f)
                n = len(pdf); meta = (pdf.get_metadata_dict().get("Title") or "").strip(); front = "" if title or good_title(meta) else front_title(pdf); pdf.close()
            if not n:
                raise ValueError("This PDF has no pages.")
            d = {"id": new_id("d"), "title": title or front or nice_title(meta, f), "path": str(f), "sha256": sha, "pages": n, "kind": "pdf",
                 "ready": False, "progress": 0.0, "added": iso()}
            self.docs[d["id"]] = d; self.save()
        return {**d, "_new": True}

    def rename(self, id: str, title: str) -> dict:
        d = self.get(id); d["title"] = " ".join(title.split())[:200] or d["title"]; self.save(); self.lab.tell(type="library")
        return self.public(d)

    def forget(self, id: str):
        d = self.get(id)
        with self.lab.lock:
            del self.docs[id]; self.save(); self._close(id)
            for (r, t) in self.lab.db.execute("select rowid,t from pages where doc=?", (id,)).fetchall():
                self.lab.db.execute("insert into pages_fts(pages_fts,rowid,t) values('delete',?,?)", (r, t))
            self.lab.db.execute("delete from pages where doc=?", (id,)); self.lab.db.execute("delete from vecs where k like ?", (f"p:{id}:%",))
            self.version += 1
        own = self.lab.root / "library/files"
        if Path(d["path"]).is_relative_to(own):
            Path(d["path"]).unlink(missing_ok=True)
        self.lab.tell(type="library")

    # ---- reading pages in, in the background
    def start(self):
        if self.worker and self.worker.is_alive():
            return
        self.worker = threading.Thread(target=self._work, name="library", daemon=True); self.worker.start()

    def stop(self):
        self._stop = True
        if self.worker: self.worker.join(5)

    def _work(self):
        while not self._stop:
            d = next((x for x in list(self.docs.values()) if not x["ready"] and not x.get("problem")), None)
            if not d:
                return
            try:
                self.read_in(d)
            except NotFound:
                continue
            except Exception as ex:
                d["problem"] = why_not(ex); self.save()
            self.lab.tell(type="library", id=d["id"])

    def read_in(self, d: dict):
        id = d["id"]
        done = {r[0] for r in self.lab.db.execute("select n from pages where doc=?", (id,))}
        for n in range(1, d["pages"] + 1):
            if self._stop or id not in self.docs:
                return
            if n not in done:
                t = clean(self._pdf_text(id, n))
                if len(re.findall(r"\w", t)) < 12:  # a scan: read the picture of the page instead
                    try:
                        t = clean(ocr.read(self.render(id, n, 1700), self.lab.settings["ocr_language"]))
                    except ocr.NoReader:
                        t = ""
                with self.lab.lock:
                    if id not in self.docs:
                        return
                    cur = self.lab.db.execute("insert or ignore into pages(doc,n,t) values(?,?,?)", (id, n, t))
                    if cur.rowcount:
                        self.lab.db.execute("insert into pages_fts(rowid,t) values(?,?)", (cur.lastrowid, t))
            if n % 40 == 0:
                d["progress"] = round(n / d["pages"], 3); self.lab.tell(type="library", id=id, progress=d["progress"])
        d["ready"], d["progress"] = True, 1.0; self.version += 1; self.save()

    # ---- pages
    def _doc(self, id: str) -> pdfium.PdfDocument:
        if id not in self._open:
            p = Path(self.get(id)["path"])
            if not p.exists():
                raise NotFound(f"The original file has moved: {p}")
            if len(self._open) > 6:
                self._open.pop(next(iter(self._open))).close()
            self._open[id] = pdfium.PdfDocument(p)
        return self._open[id]

    def _close(self, id):
        with PDFIUM:
            if id in self._open: self._open.pop(id).close()

    def _check(self, id: str, n: int):
        if not 1 <= n <= self.get(id)["pages"]:
            raise NotFound("That page doesn't exist.")

    def _pdf_text(self, id: str, n: int) -> str:
        with PDFIUM:
            page = self._doc(id)[n - 1]; tp = page.get_textpage(); t = tp.get_text_bounded(); tp.close(); page.close()
        return t

    def text(self, id: str, n: int) -> str:
        self._check(id, n)
        r = self.lab.db.execute("select t from pages where doc=? and n=?", (id, n)).fetchone()
        return r[0] if r else clean(self._pdf_text(id, n))

    def render(self, id: str, n: int, width: int) -> Image.Image:
        self._check(id, n)
        with PDFIUM:
            page = self._doc(id)[n - 1]
            im = page.render(scale=min(6, width / page.get_width())).to_pil().convert("RGB"); page.close()
        return im

    def words(self, id: str, n: int, width: int) -> list[tuple[str, tuple[float, float, float, float]]]:
        """Each word with its box, in pixels of a page drawn `width` wide."""
        self._check(id, n)
        with PDFIUM:
            page = self._doc(id)[n - 1]; w, h = page.get_size(); k = width / w
            tp = page.get_textpage(); out = []; cur = ""; box = None
            for i in range(tp.count_chars()):
                c = tp.get_text_range(i, 1)
                if c == "\x02": continue
                if not c.strip():
                    if cur: out.append((cur, box))
                    cur, box = "", None
                    continue
                l, b, r, t = tp.get_charbox(i, loose=True); x = (l * k, (h - t) * k, r * k, (h - b) * k)
                if box and (abs(x[1] - box[1]) > (box[3] - box[1]) * 0.8):
                    out.append((cur, box)); cur, box = "", None
                cur += c; box = x if box is None else (min(box[0], x[0]), min(box[1], x[1]), max(box[2], x[2]), max(box[3], x[3]))
            if cur: out.append((cur, box))
            tp.close(); page.close()
        return out


def good_title(meta: str) -> bool:
    return len(meta) >= 4 and not re.search(r"\.(docx?|tex|dvi|pdf|indd|qxd|pptx?)$|^untitled|^microsoft|^\W+$|^[\da-f-]{12,}$", meta, re.I)


def front_title(pdf: pdfium.PdfDocument) -> str:
    """The largest words on the first page or two are usually what the book is called."""
    try:
        for i in range(min(2, len(pdf))):
            page = pdf[i]; tp = page.get_textpage(); lines: list[list] = []  # [size, middle, text]
            for k in range(min(tp.count_chars(), 1500)):
                c = tp.get_text_range(k, 1); size = pdfium.raw.FPDFText_GetFontSize(tp, k)
                if c in "\r\n": lines.append([0, 0, ""]); continue
                l, b, r, t = tp.get_charbox(k, loose=True); size = max(size, 0) if t - b < 1 else t - b
                if not lines or lines[-1][2] and abs(size - lines[-1][0]) > lines[-1][0] * .12 and c.strip(): lines.append([size, (b + t) / 2, c])
                else:
                    if not lines[-1][2].strip() and c.strip(): lines[-1][0], lines[-1][1] = size, (b + t) / 2
                    lines[-1][2] += c
            tp.close(); page.close(); lines = [x for x in lines if x[2].strip()]
            if not lines: continue
            big = max(x[0] for x in lines if len(x[2].strip()) > 2) if any(len(x[2].strip()) > 2 for x in lines) else 0
            words = " ".join(" ".join(x[2] for x in lines if x[0] > big * .85).split()); rest = [x for x in lines if x[0] <= big * .85]
            letters = sum(c.isalpha() for c in words)
            if 6 <= len(words) <= 110 and letters > len(words) * .7 and len(words.split()) <= 14 and (rest or i == 0) and spoken_of(pdf, words): return unicodedata.normalize("NFKC", words).title() if words.isupper() else unicodedata.normalize("NFKC", words)
    except Exception: pass
    return ""


def spoken_of(pdf: pdfium.PdfDocument, title: str) -> bool:
    """A real title's words come up again in the book. Covers with scrambled letters don't pass this."""
    want = {w.lower() for w in re.findall(r"[^\W\d_]{4,}", title)}
    if not want: return False
    text = ""
    for i in {min(len(pdf) - 1, 1 + round(k * (len(pdf) - 1) / 30)) for k in range(30)}:
        page = pdf[i]; tp = page.get_textpage(); text += tp.get_text_bounded().lower(); tp.close(); page.close()
    return sum(w in text for w in want) >= max(1, len(want) * .6)


def nice_title(meta: str, f: Path) -> str:
    if good_title(meta):
        return " ".join(meta.split())[:200]
    return re.sub(r"\s+", " ", re.sub(r"[_]+", " ", f.stem)).strip()[:200] or "Untitled"


def why_not(ex: Exception) -> str:
    s = str(ex)
    if "assword" in s: return "This PDF is locked with a password."
    if isinstance(ex, pdfium.PdfiumError): return "This file can't be opened as a PDF."
    if isinstance(ex, PermissionError): return "The Lab isn't allowed to read this file."
    return s or ex.__class__.__name__
