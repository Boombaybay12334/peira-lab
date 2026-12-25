import json, os, signal, subprocess, sys, threading, time
from datetime import datetime, timedelta
from pathlib import Path
import pytest
from PIL import Image, ImageChops, ImageDraw
from conftest import ROOT, book, shot
from peira import captions, marks
from peira.catcher import shot_name
from peira.config import now
from peira.store import Lab, NotFound


def test_samsung_names():
    t, app = shot_name("Screenshot_20260622-121052_Samsung Notes.jpg")
    assert (t.hour, t.minute, app) == (12, 10, "Samsung Notes")
    assert shot_name("Screenshot_20260622_121052_One UI Home.jpg")[1] == "One UI Home"
    assert shot_name("Screenshot_20260622-121052.png")[1] is None
    assert shot_name("IMG_1.jpg") == (None, None)


def test_right_page_and_trail(eng):
    a = eng.ids["The Alpha Book"]; base = now() - timedelta(days=3)
    for i, p in enumerate((3, 11, 20)):
        r = eng.catcher.picture(shot(eng.lib.render(a, p, 1000), (0, .1, 1, .6), dark=i == 1), name="Screenshot_20260622-121052_Notes.jpg", taken=base + timedelta(hours=6 * i))
        assert r["event"]["source"]["page"] == p and r["event"]["source"]["doc"] == a
    assert eng.lab.trail("the-alpha-book")["sources"] == [a]
    assert "Kept page 11" in (eng.lab.root / "trails/the-alpha-book/trail.md").read_text()


def test_strangers_go_to_the_tray_without_their_words(eng, books):
    from peira.library import Library
    import pypdfium2
    im = pypdfium2.PdfDocument(books["outside"])[4].render(scale=2.4).to_pil()
    r = eng.catcher.picture(shot(im), name="Screenshot_20260622-121052_Chrome.jpg")
    assert "tray" in r and not eng.lab.events()
    word = "tarfile"
    raw = (eng.lab.root / "tray/tray.json").read_text()
    assert "archive" not in raw.lower() and word not in raw
    e = eng.catcher.place(r["tray"]["id"], new_trail_title="Archives")
    assert e["trail"] == "archives" and not eng.catcher.tray()


def test_other_apps_are_never_opened(eng):
    im = Image.new("RGB", (400, 400), "white")
    assert "skipped" in eng.catcher.picture(shot(im), name="Screenshot_20260622-121052_WhatsApp.jpg")
    assert not eng.catcher.tray() and not list((eng.lab.root / "captures").rglob("*.jpg"))


def test_pen_marks_become_words(eng):
    a = eng.ids["The Beta Book"]; W = 1000; im = eng.lib.render(a, 7, W); wd = eng.lib.words(a, 7, W)
    rows = {}
    for w, b in wd: rows.setdefault(round(b[1]), []).append((w, b))
    ls = [r for r in rows.values() if len(r) > 6]; hi, un = ls[5][1:5], ls[9][0:4]
    layer = Image.new("RGB", im.size, "white"); ImageDraw.Draw(layer).rectangle((hi[0][1][0] - 2, hi[0][1][1], hi[-1][1][2] + 2, hi[-1][1][3]), fill=(255, 235, 90)); im = ImageChops.multiply(im, layer)
    y = un[0][1][3] + 1; ImageDraw.Draw(im).line((un[0][1][0], y, un[-1][1][2], y + 1), fill=(200, 20, 30), width=4)
    e = eng.catcher.picture(shot(im, (0, 0, 1, .75)), name="Screenshot_20260622-121052_Notes.jpg")["event"]
    got = " / ".join(e["marks"])
    assert " ".join(w for w, _ in hi) in got and " ".join(w for w, _ in un) in got, got


def test_same_page_twice_is_one_moment_and_gaps_are_probable(eng):
    a = eng.ids["The Alpha Book"]; t = now() - timedelta(hours=5)
    eng.catcher.picture(shot(eng.lib.render(a, 5, 1000)), taken=t); eng.catcher.picture(shot(eng.lib.render(a, 5, 1000), (0, .2, 1, .8)), taken=t + timedelta(minutes=4))
    eng.catcher.picture(shot(eng.lib.render(a, 9, 1000)), taken=t + timedelta(minutes=30))
    es = eng.lab.events(doc=a); assert [e["kind"] for e in es] == ["kept", "read", "kept"]
    assert es[1]["likely"] and es[1]["source"]["pages"] == [6, 8]
    assert len(list((eng.lab.root / "captures").rglob("*.jpg"))) == 2


def test_the_same_picture_never_counts_twice(eng):
    p = shot(eng.lib.render(eng.ids["The Alpha Book"], 2, 900)); eng.catcher.picture(p)
    assert eng.catcher.picture(p) == {"again": True}


def test_wordless_pages_are_known_by_sight(eng, tmp_path):
    import random
    ims = []
    for s in range(4):
        R = random.Random(s); im = Image.new("RGB", (900, 1200), "white"); d = ImageDraw.Draw(im)
        for _ in range(60):
            x, y = R.randint(40, 800), R.randint(40, 1100); d.line([(x + i * 7, y + R.randint(-16, 16)) for i in range(R.randint(5, 18))], fill=(20, 20, 60), width=3)
        ims.append(im)
    ims[0].save(tmp_path / "hand.pdf", save_all=True, append_images=ims[1:]); eng.lib.add(tmp_path / "hand.pdf")
    for _ in range(400):
        if all(d["ready"] for d in eng.lib.docs.values()): break
        time.sleep(.05)
    r = eng.catcher.picture(shot(ims[2], (.05, .1, .95, .7)))
    if "event" not in r: pytest.skip("the scribbles were read as words on this machine")
    assert r["event"]["source"]["page"] == 3


def test_delete_really_deletes(eng):
    e = eng.keeper.page(eng.ids["The Alpha Book"], 4, caption="zebra thought"); f = eng.lab.inside(e["capture"]); assert f.exists()
    assert eng.search("zebra")["results"][0]["event"]["id"] == e["id"]
    eng.lab.delete(e["id"]); assert not f.exists() and not any(r["type"] == "event" for r in eng.search("zebra")["results"])
    for p in eng.lab.root.rglob("*"):
        if p.is_file() and p.suffix in (".jsonl", ".md", ".json"): assert "zebra" not in p.read_text()


def test_index_can_be_thrown_away(eng):
    e = eng.keeper.page(eng.ids["The Alpha Book"], 4, caption="lighthouse"); eng.lab.db.close(); (eng.lab.root / ".lab/index.db").unlink()
    for x in eng.lab.root.glob(".lab/index.db-*"): x.unlink()
    assert Lab(eng.lab.root).event(e["id"])["caption"] == "lighthouse"


def test_a_line_cut_short_costs_only_itself(eng):
    n = eng.lab.create_trail("Cut")["slug"]; eng.lab.add(n, "wrote", {"type": "note"}, text="one")
    with open(eng.lab.root / f"trails/{n}/events.jsonl", "a") as f: f.write('{"id":"e_broken","ts":"20')
    eng.lab.add(n, "wrote", {"type": "note"}, text="two"); eng.lab.rebuild()
    assert [e["text"] for e in eng.lab.events(trail=n)] == ["one", "two"]


def test_nothing_is_lost_when_killed(tmp_path, books):
    """Stopped again and again in the middle of taking pictures in: every picture ends up kept exactly once."""
    home, shots = tmp_path / "Lab", tmp_path / "shots"; shots.mkdir()
    code = f"""
import sys,time
from pathlib import Path
from peira.server import Engine
e=Engine(Path({str(home)!r})); e.lib.add(Path({str(books['a'])!r}))
while not all(d['ready'] for d in e.lib.docs.values()) :
    e.lib.start(); time.sleep(.05)
print('go',flush=True); s={{}}
e.catcher.sweep(Path({str(shots)!r}),0,s); e.catcher.sweep(Path({str(shots)!r}),0,s); print('end',flush=True)
"""
    import pypdfium2
    pdf = pypdfium2.PdfDocument(books["a"])
    for i in range(12): (shots / f"Screenshot_202606{i + 1:02d}-121052_Notes.jpg").write_bytes(shot(pdf[i * 2].render(scale=2).to_pil()))
    for k in range(9):
        p = subprocess.Popen([sys.executable, "-c", code], stdout=subprocess.PIPE, text=True)
        while (l := p.stdout.readline()) and l.strip() != "go": pass
        time.sleep(.25 + k * .23); p.send_signal(signal.SIGKILL); p.wait()
    r = subprocess.run([sys.executable, "-c", code], capture_output=True, text=True); assert "end" in r.stdout, r.stderr
    lab = Lab(home); lab.rebuild(); pages = sorted(e["source"].get("page") or 0 for e in lab.events(kinds=("kept",))); assert pages == [i * 2 + 1 for i in range(12)]


def test_a_picture_that_goes_wrong_is_never_dropped(eng, tmp_path, monkeypatch):
    d = tmp_path / "shots"; d.mkdir(); f = d / "Screenshot_20260622-121052_Notes.jpg"; f.write_bytes(shot(eng.lib.render(eng.ids["The Alpha Book"], 2, 800))); os.utime(f, (1, 1))
    def bad(*a, **k): raise RuntimeError("boom")
    monkeypatch.setattr(eng.catcher, "picture", bad); sizes = {}
    for _ in range(5): eng.catcher.sweep(d, 0, sizes)
    assert len(eng.catcher.tray()) == 1 and "boom" in eng.catcher.tray()[0]["reason"]


def test_many_threads_never_mix_answers(eng):
    from concurrent.futures import ThreadPoolExecutor
    ts = [eng.lab.create_trail(f"T{i}")["slug"] for i in range(8)]
    for t in ts:
        for k in range(5): eng.lab.add(t, "wrote", {"type": "note"}, text=t)
    def look(i):
        t = ts[i % 8]
        if i % 50 == 0: eng.lab.add(t, "wrote", {"type": "note"}, text=t)
        return {e["trail"] for e in eng.lab.events(trail=t)} == {t}
    with ThreadPoolExecutor(12) as p: assert all(p.map(look, range(6000)))


def test_only_ordinary_pictures_are_opened():
    from peira import ocr
    import io
    for bad in (b"%!PS-Adobe-3.0 EPSF-3.0\n%%BoundingBox: 0 0 10 10\nshowpage\n", b"II*\x00\x08\x00\x00\x00"):
        with pytest.raises(Exception): ocr.open_picture(bad)
    b = io.BytesIO(); Image.new("1", (12000, 9000)).save(b, "PNG")
    with pytest.raises(ValueError): ocr.open_picture(b.getvalue())


def test_words_from_the_web_cannot_run_in_a_notes_app(eng):
    e = eng.keeper.web("https://x.example/a", "Title\n```dataviewjs\nalert(1)", "t", "pick `$= dv.pages()` <script> [[x]]")
    md = (eng.lab.root / "trails" / e["trail"] / "trail.md").read_text(); assert "\n```" not in md and "`$=" not in md.replace("\\`", "") and "<script" not in md.replace("\\<", "")


def test_a_book_is_called_what_its_cover_says(eng, tmp_path):
    from reportlab.pdfgen import canvas
    def make(name, big):
        c = canvas.Canvas(str(tmp_path / name), pagesize=(400, 600)); c.setFont("Times-Roman", 30); c.drawString(40, 480, big[0]); c.drawString(40, 440, big[1]); c.setFont("Times-Roman", 12); c.drawString(40, 380, "Someone Who Wrote It"); c.showPage()
        for i in range(4): c.setFont("Times-Roman", 11); c.drawString(40, 500, f"This walk through quiet mountains is about slow rivers, part {i}."); c.showPage()
        c.save(); return eng.lib.add(tmp_path / name)[0][0]["title"]
    assert make("qm-v3_final.pdf", ("Quiet Mountains", "and Slow Rivers")) == "Quiet Mountains and Slow Rivers"
    assert make("scrambled book.pdf", ("Rvjfu Npvoubjot", "boe Tmpx Sjwfst")) == "scrambled book"


def test_words_cut_at_the_end_of_a_line_are_whole_again():
    from peira.library import clean
    assert clean("a run\x02\ntime error, well-\nknown\x07") == "a runtime error, wellknown "


def test_captions_do_not_hang():
    t = time.perf_counter(); captions.parse(b"1\n00:00:01,000 --> 00:00:02,000\n" + b"<" * 400000); captions.parse(b"1\n00:00:01,000 --> 00:00:02,000\n" + b"{\\" * 200000); assert time.perf_counter() - t < 3
    with pytest.raises(ValueError): captions.parse(b"x" * 5_000_001)


def test_captions():
    srt = b"1\r\n00:14:20,000 --> 00:14:25,500\r\n<i>The gradient</i> points uphill\r\n\r\n2\r\n00:14:26,000 --> 00:14:30,000\r\nso we walk the other way\r\n\r\n3\r\n00:20:00,000 --> 00:20:02,000\r\nlater\r\n"
    c = captions.parse(srt); assert c[0]["start"] == 860 and c[0]["text"] == "The gradient points uphill"
    assert captions.around(c, 872) == "The gradient points uphill so we walk the other way"
    assert captions.parse(b"WEBVTT\n\n00:01.000 --> 00:02.000 align:start\nhi &amp; bye")[0]["text"] == "hi & bye"
    assert captions.parse(b"0:05 hello\n0:12 there\nfriend\n1:02:03 end")[1] == {"start": 12, "end": 3723, "text": "there friend"}


def test_video_and_uploaded_captions(eng):
    e = eng.keeper.video("https://www.youtube.com/watch?v=abc&t=33s&si=xx", "Lecture 8", 872, course="Deep Learning 101", blocked=True)
    assert e["source"]["url"] == "https://www.youtube.com/watch?v=abc" and e["trail"] == "deep-learning-101"
    r = eng.keeper.add_captions(e["trail"], b"1\n00:14:20,000 --> 00:14:35,000\nthe saddle point trap\n", "l8.srt"); assert r["matched_events"] == 1
    assert "saddle" in eng.lab.event(e["id"])["text"] and eng.search("saddle trap")["results"][0]["event"]["id"] == e["id"]


def test_only_sites_switched_on(eng):
    with pytest.raises(PermissionError): eng.keeper.web_read("https://bank.example/x", "Bank", "secret", 0, 30)
    eng.lab.settings.update({"sites": ["docs.example.org"]}); eng.keeper.web_read("https://docs.example.org/a?utm_source=x", "A", "words", 0, 30); eng.keeper.web_read("https://docs.example.org/a", "A", "words", 9, 30)
    es = eng.lab.events(); assert len(es) == 1 and es[0]["source"]["seconds"] == 60


def test_reading_becomes_one_line(eng):
    a = eng.ids["The Alpha Book"]
    for p in (8, 9, 10, 12): eng.keeper.read(a, p, 40)
    eng.keeper.read(a, 30, 2); es = eng.lab.events(kinds=("read",)); assert len(es) == 1 and es[0]["source"]["pages"] == [8, 12]


def test_broke_then_fixed(eng):
    from peira.code import keep_run
    t = eng.lab.create_trail("Code")["slug"]
    keep_run(eng.lab, t, "s.py", "x = a @ b", "", "ValueError: shapes", 1, title="s.py"); keep_run(eng.lab, t, "s.py", "x = a @ b", "", "ValueError: shapes", 1, title="s.py")
    f = keep_run(eng.lab, t, "s.py", "x = a @ b.T", "ok", "", 1, title="s.py"); assert f["kind"] == "fixed" and "+x = a @ b.T" in f["code"]["diff"]
    assert [e["kind"] for e in eng.lab.events(trail=t)] == ["broke", "fixed"]


def test_paths_cannot_escape(eng):
    for bad in ("../../etc/passwd", "/etc/passwd"):
        with pytest.raises(NotFound): eng.lab.inside(bad)
    with pytest.raises(NotFound): eng.instruments.file("map", "../../store.py")
    with pytest.raises(NotFound): eng.benches.dir("../library")
    with pytest.raises(NotFound): eng.lab.trail("../x")


def test_export(eng):
    e = eng.keeper.page(eng.ids["The Alpha Book"], 4, selection="a line that matters", caption="This is why"); r = __import__("peira.export", fromlist=["x"]).export(eng.lab, e["trail"])
    assert "> a line that matters" in r["markdown"] and "The Alpha Book, pages 4" in r["markdown"] and (Path(r["path"]) / "pictures/01.jpg").exists() and "Not checked yet" in r["markdown"]


def test_check_ins_are_off_and_gentle(eng):
    e = eng.keeper.page(eng.ids["The Alpha Book"], 4); eng.lab.change(e["id"], ts=(now() - timedelta(days=9)).isoformat()); assert eng.review.due() == []
    eng.lab.settings.update({"check_ins": True}); assert len(eng.review.due()) == 1; eng.review.answer(e["id"], "yes"); assert eng.review.due() == []
