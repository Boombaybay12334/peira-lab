"""Fills an empty Lab with invented reading, to look at the interface with. Never touches a Lab that has anything in it.
   PEIRA_HOME=/tmp/demo/Lab ../engine/.venv/bin/python dev/demo.py"""
import io, math, os, random, re, sys, textwrap, time
from datetime import timedelta
from pathlib import Path
from pydoc_data import topics
from PIL import Image, ImageDraw
from reportlab.lib.pagesizes import A5
from reportlab.pdfgen import canvas
from peira.config import home, now
from peira.server import Engine
from peira.code import keep_run

if home().exists() and any((home() / "trails").glob("*")): sys.exit("This Lab isn't empty.")
R = random.Random(4); shelf = home().parent / "demo-books"; shelf.mkdir(parents=True, exist_ok=True)
T = {k: [" ".join(p.split()) for p in re.sub(r"[*`|]|\[\d+\]|:\w+:", "", v).split("\n\n") if len(p) > 90 and "::=" not in p and "   " not in p.strip()[:4]] for k, v in topics.topics.items()}
T = {k: v for k, v in T.items() if len(v) >= 3}
W, H = A5


def book(name, title, sub, cover, keys, pages):
    f = shelf / f"{name}.pdf"; c = canvas.Canvas(str(f), pagesize=A5); c.setTitle(title)
    c.setFillColorRGB(*cover); c.rect(0, 0, W, H, stroke=0, fill=1); c.setFillColorRGB(.96, .92, .84); c.setFont("Times-Roman", 34)
    y = H - 130
    for l in textwrap.wrap(title, 16): c.drawString(38, y, l); y -= 40
    c.setFont("Times-Italic", 14); c.drawString(38, y - 8, sub); c.setStrokeColorRGB(.96, .92, .84); c.setLineWidth(1.2)
    p = c.beginPath(); p.moveTo(0, 150)
    for x in range(0, int(W) + 4, 4): p.lineTo(x, 120 + 40 * math.sin(x / 38 + len(name)) * math.exp(-((x - 200) / 190) ** 2) + 9 * math.sin(x / 9))
    c.drawPath(p); c.showPage(); n = 1; k = 0
    while n < pages:
        key = keys[k % len(keys)]; k += 1; c.bookmarkPage(f"s{n}"); c.addOutlineEntry(f"{k}  {key[1]}", f"s{n}", 0)
        c.setFillColorRGB(.1, .08, .06); c.setFont("Times-Roman", 21); c.drawString(44, H - 74, f"{k}   {key[1]}"); y = H - 106; fig = 0
        for para in T[key[0]] * 6:
            ls = textwrap.wrap(para, 66)
            if y - 14.5 * len(ls) < 56:
                c.setFont("Times-Roman", 9.5); c.drawCentredString(W / 2, 28, str(n + 1)); c.showPage(); n += 1; y = H - 54
                if n >= pages or n % 9 == 0: break
                if n % 4 == 1:
                    c.setStrokeColorRGB(.2, .16, .13); c.setLineWidth(.8); c.line(80, y - 130, 340, y - 130); c.line(80, y - 130, 80, y - 8); c.setLineWidth(1.6); p = c.beginPath(); a = R.random() * 2 + .6
                    p.moveTo(80, y - 14)
                    for x in range(0, 256, 4): p.lineTo(82 + x, y - 128 + 110 * math.exp(-x / (60 * a)) + 6 * math.sin(x / 11))
                    c.drawPath(p); c.setFont("Times-Italic", 10); c.setFillColorRGB(.1, .08, .06); c.drawCentredString(210, y - 150, f"Figure {k}.{n % 7 + 1}. What happens as the step gets smaller."); y -= 176
            c.setFont("Times-Roman", 11); c.setFillColorRGB(.1, .08, .06)
            for i, l in enumerate(ls): c.drawString(44 if i else 56, y, l); y -= 14.5
            y -= 5
        else: c.showPage(); n += 1
    c.save(); return f


names = lambda *k: [(x, t) for x, t in k if x in T] or [(x, x.capitalize()) for x in list(T)[:6]]
A = book("language", "How Programs Mean Things", "names, objects and what holds them together", (.42, .16, .10), names(("naming", "Names and binding"), ("objects", "Objects"), ("typesmapping", "Maps"), ("exceptions", "When things break"), ("compound", "Compound statements"), ("class", "Classes")), 148)
B = book("chance", "Lectures on Chance", "notes from the second year", (.16, .22, .30), names(("comparisons", "Comparing"), ("numeric-types", "Numbers"), ("function", "Functions"), ("import", "Bringing things in"), ("formatstrings", "Writing it down")), 92)
C = book("harbours", "Harbours of the Old Sea", "trade, storms and silt", (.30, .27, .18), names(("import", "The import trade"), ("specialnames", "Names of the harbours"), ("customization", "Customs"), ("context-managers", "Keepers")), 210)
D = book("measure", "Measure and Number", "", (.22, .18, .16), names(("numbers", "Numbers"), ("operator-summary", "Order")), 64)
eng = Engine(); lab, lib = eng.lab, eng.lib; a, b, h, d = (lib.add(f)[0][0]["id"] for f in (A, B, C, D))
while not all(x["ready"] for x in lib.docs.values()): time.sleep(.1)
N = now()


def at(days, hour, minute): return (N - timedelta(days=days)).replace(hour=hour, minute=minute, second=0, microsecond=0)
def line(doc, page):
    s = [x.strip() for x in re.split(r"(?<=[.])\s+", " ".join(lib.text(doc, page).split())) if 70 < len(x) < 190]; return R.choice(s) if s else None
def keep(doc, page, t, marks=1, caption=""):
    m = [x for x in {line(doc, page) for _ in range(marks)} if x] if marks else []; ti = lib.docs[doc]["title"]
    im = lib.render(doc, page, 1000)
    if m:
        ws = lib.words(doc, page, 1000); g = ImageDraw.Draw(im); want = m[0].split()
        for i in range(len(ws)):
            if [w for w, _ in ws[i:i + len(want)]] == want:
                for w, x in ws[i:i + len(want)]: g.line((x[0], x[3] + 1, x[2] + 5, x[3] + 2), fill=(190, 60, 30), width=3)
                break
    o = io.BytesIO(); im.save(o, "JPEG", quality=84); i = f"e_demo{R.getrandbits(40):x}"
    lab.add(lab.trail_for(doc, ti, "book")["slug"], "kept", {"type": "pdf", "doc": doc, "title": ti, "page": page, "from": "tab"}, ts=t, id=i, text=lib.text(doc, page), marks=m, caption=caption, capture=lab.save_capture(i, o.getvalue()))
def read(doc, x, y, t, likely=False):
    ti = lib.docs[doc]["title"]; tr = lab.trail_for(doc, ti, "book")["slug"]
    lab.add(tr, "read", {"type": "pdf", "doc": doc, "title": ti, "page": x, "pages": [x, y], "seconds": 90 * (y - x + 1)}, ts=t, likely=likely)


def board(words, n):
    im = Image.new("RGB", (1280, 720), (34, 52, 48)); g = ImageDraw.Draw(im); r = random.Random(n)
    from PIL import ImageFont
    f = next((ImageFont.truetype(p, 44) for p in ("/usr/share/fonts/truetype/dejavu/DejaVuSerif.ttf",) if os.path.exists(p)), ImageFont.load_default(44))
    for i, w in enumerate(words): g.text((90, 80 + i * 84), w, fill=(232, 228, 214), font=f)
    pts = [(760 + i * 4, 560 - 380 * math.exp(-i / 34) + r.randint(-2, 2)) for i in range(100)]; g.line(pts, fill=(240, 205, 130), width=6); g.line((750, 140, 750, 570, 1190, 570), fill=(200, 205, 195), width=4)
    o = io.BytesIO(); im.save(o, "JPEG", quality=85); return o.getvalue()


for p, dd, hh in ((6, 13, 21), (9, 13, 21), (17, 12, 20), (18, 12, 20), (26, 12, 21), (41, 9, 22), (44, 9, 22), (45, 9, 22), (63, 5, 19), (71, 5, 20), (74, 5, 20)): keep(h, p, at(dd, hh, R.randint(2, 55)))
read(h, 1, 28, at(12, 20, 5)); read(h, 36, 48, at(9, 21, 40)); read(h, 60, 76, at(5, 19, 0)); read(h, 49, 59, at(5, 18, 40), True)
for p, dd, hh in ((4, 11, 18), (12, 10, 17), (13, 10, 17), (30, 4, 20), (33, 4, 20)): keep(b, p, at(dd, hh, R.randint(2, 55)))
read(b, 1, 14, at(10, 17, 0)); read(b, 28, 35, at(4, 20, 0))
vt = lab.trail_for("course:Linear algebra lectures", "Linear algebra lectures", "course")["slug"]
for i, (sec, cap, bw) in enumerate(((872, "So if the step is too large you jump right over the valley, and you land higher up than where you started.", ["step too large:", "x' = x - 2.1 g(x)", "it climbs out"]), (1984, "Nothing here says the bottom you reach is the lowest one. It only says you stopped going down.", ["a minimum", "is not", "the minimum"]))):
    lab.add(vt, "watched", {"type": "video", "url": "https://video.example/linear/8", "title": "Lecture 8. Why the steps shrink", "course": "Linear algebra lectures", "second": sec}, ts=at(2, 21, 14 + 21 * i), text=cap, capture=lab.save_capture(f"v{i}", board(bw, i)))
lab.add(vt, "wrote", {"type": "note"}, ts=at(2, 21, 50), text="So the learning rate is a promise about how curved the ground is.")
keep(a, 5, at(3, 20, 12)); keep(a, 8, at(3, 20, 41), 2, "This is why two names can change the same list."); read(a, 1, 14, at(3, 20, 5)); keep(a, 23, at(1, 21, 8)); keep(a, 24, at(1, 21, 15), 0); keep(a, 31, at(1, 21, 52), 1); read(a, 20, 33, at(1, 21, 0)); read(a, 15, 19, at(1, 20, 50), True)
slug = lab.trail_for(a, "", "book")["slug"]; bes = {"doc": a, "page": 24}
x = keep_run(lab, slug, "s", "def grow(items=[]):\n    items.append(1)\n    return items\n\nassert grow() == [1]\nassert grow() == [1]", "", "Traceback (most recent call last):\n  line 6\nAssertionError", .1, title="Shared lists", beside=bes); lab.change(x["id"], ts=at(1, 21, 30).isoformat(), session=lab.session_for(at(1, 21, 30)))
y = keep_run(lab, slug, "s", "def grow(items=None):\n    items = list(items or [])\n    items.append(1)\n    return items\n\nassert grow() == [1]\nassert grow() == [1]", "", "", .1, title="Shared lists", beside=bes); lab.change(y["id"], ts=at(1, 21, 38).isoformat(), session=lab.session_for(at(1, 21, 38)))
keep(a, 58, at(0, 0, 40)); keep(a, 61, at(0, 1, 5), 2, "Read this again before the exam."); read(a, 55, 62, at(0, 0, 30))
im = Image.new("RGB", (900, 1300), "#dfe7dc"); g = ImageDraw.Draw(im)
for i in range(8): g.rounded_rectangle((60 + 160 * (i % 2), 90 + i * 140, 640 + 160 * (i % 2), 190 + i * 140), 22, fill="white" if i % 2 else "#cfe6c4")
o = io.BytesIO(); im.save(o, "JPEG"); eng.catcher.picture(o.getvalue(), name="Screenshot_20261224-211000_Chrome.jpg")
one = io.BytesIO(); lib.render(d, 9, 900).crop((0, 0, 900, 210)).save(one, "JPEG"); eng.catcher.picture(one.getvalue(), name="Screenshot_20261224-221000_Samsung Notes.jpg")
c = eng.benches.create("Why does it diverge?"); eng.benches.save(c["slug"], {"nodes": [
    {"id": "n0", "type": "file", "file": "x.pdf", "x": -500, "y": 0, "width": 440, "height": 660, "peira": {"kind": "page", "doc": a, "page": 61}},
    {"id": "n1", "type": "file", "file": "cells/c1.py", "x": 0, "y": 0, "width": 520, "height": 400, "peira": {"kind": "cell", "cell": "c1"}},
    {"id": "n2", "type": "file", "file": "i", "x": 580, "y": 0, "width": 600, "height": 400, "peira": {"kind": "instrument", "name": "training-view", "state": {}}},
    {"id": "n3", "type": "file", "file": "i", "x": 580, "y": 440, "width": 600, "height": 470, "peira": {"kind": "instrument", "name": "compare", "state": {"text": "\n".join(f"{.60 + (i % 7) / 50:.3f}, {.655 + (i % 5) / 45:.3f}" for i in range(24))}}},
    {"id": "n4", "type": "text", "x": 0, "y": 440, "width": 520, "height": 220, "text": "**Guess:** the step is larger than 2 divided by the curvature.\n\nIf that is right, halving it should be enough. If it isn't, the shape of the ground is not what I think."}],
    "edges": [{"id": "e1", "fromNode": "n0", "toNode": "n1"}, {"id": "e2", "fromNode": "n1", "toNode": "n2"}]},
    {"c1": "# gradient descent, two step sizes\nfrom peira_track import log\n\nx, y = 4.0, 4.0\nfor step in range(60):\n    x -= 0.31 * 2 * x\n    y -= 0.97 * 2 * y\n    log(step, careful=x*x, bold=y*y)\nprint('careful', round(x, 6), ' bold', round(y, 3))"})
eng.lib.stop(); print("ready", home())
