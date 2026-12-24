import io, os, sys, textwrap, time
from pathlib import Path
import pytest
from PIL import Image, ImageDraw
from reportlab.lib.pagesizes import A5
from reportlab.pdfgen import canvas

ROOT = Path(__file__).parents[2]


def corpus(mods, without=""):
    """Real English text that every Python has: the standard library's own documentation."""
    import importlib, inspect
    out = []
    for m in mods:
        mod = importlib.import_module(m)
        for o in [mod, *vars(mod).values()]:
            d = inspect.getdoc(o) if not isinstance(o, (int, str, float, tuple, dict, list)) else None
            if d and len(d) > 60: out.append(" ".join(d.split()))
    return " ".join(x for x in dict.fromkeys(out) if x[:60] not in without)


def book(path, title, text, pages, picture_only=False):
    c = canvas.Canvas(str(path), pagesize=A5); c.setTitle(title); lines = textwrap.wrap(text, 62); per = 30
    for p in range(min(pages, len(lines) // per)):
        c.setFont("Times-Roman", 11.5); y = 540
        for l in lines[p * per:(p + 1) * per]: c.drawString(40, y, l); y -= 16.5
        c.drawString(200, 25, str(p + 1)); c.showPage()
    c.save(); return path


@pytest.fixture(scope="session")
def books(tmp_path_factory):
    d = tmp_path_factory.mktemp("books")
    a = corpus(["argparse", "logging", "decimal", "statistics", "subprocess", "threading"]); b = corpus(["email.message", "datetime", "random", "pathlib", "collections", "inspect"], a)
    return {"a": book(d / "alpha.pdf", "The Alpha Book", a, 40), "b": book(d / "beta.pdf", "The Beta Book", b, 40),
            "outside": book(d / "other.pdf", "Somewhere Else", corpus(["tarfile", "zipfile", "unittest", "socket", "ssl", "http.client"], a + b), 20)}


@pytest.fixture
def eng(tmp_path, books):
    from peira.server import Engine
    e = Engine(tmp_path / "Lab", port=4777, tab_port=48123)
    e.lib.add(books["a"]); e.lib.add(books["b"])
    for _ in range(200):
        if all(d["ready"] for d in e.lib.docs.values()): break
        time.sleep(0.05)
    e.ids = {d["title"]: d["id"] for d in e.lib.docs.values()}
    yield e
    e.lib.stop(); e.tab.stop()


def shot(im, box=None, dark=False, q=80):
    if box: W, H = im.size; im = im.crop((int(box[0] * W), int(box[1] * H), int(box[2] * W), int(box[3] * H)))
    if dark:
        from PIL import ImageOps; im = ImageOps.invert(im.convert("RGB"))
    b = io.BytesIO(); im.convert("RGB").save(b, "JPEG", quality=q); return b.getvalue()
