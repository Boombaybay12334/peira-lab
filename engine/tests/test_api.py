import asyncio, base64, json, os, time, urllib.request, urllib.error, uuid
from datetime import timedelta
import pytest
from fastapi.testclient import TestClient
from conftest import ROOT, shot
from peira.server import make_app
from peira.tablink import seal, unseal


@pytest.fixture
def web(eng):
    with TestClient(make_app(eng), base_url="http://127.0.0.1:4777") as c:
        c.headers["X-Peira-Token"] = eng.token; yield c


def test_the_door(eng, web):
    at = lambda base, **h: TestClient(web.app, base_url=base, headers=h, follow_redirects=False); home = "http://peira.localhost:4777"
    bare = at(home); assert bare.get("/api/state").status_code == 401 and bare.get("/").status_code == 401
    assert at("http://evil.example", **{"X-Peira-Token": eng.token}).get("/api/state").status_code == 403
    assert web.get("/api/state", headers={"Origin": "https://evil.example"}).status_code == 403
    # a code opens one window, once
    code = web.post("/api/window").json()["url"].split("=")[1]; r = bare.get(f"/?code={code}"); assert r.status_code == 303 and "httponly" in r.headers["set-cookie"].lower() and eng.token not in r.headers["set-cookie"]
    assert bare.get("/api/state").status_code == 200 and "set-cookie" not in at(home).get(f"/?code={code}").headers and "set-cookie" not in at(home).get(f"/?token={eng.token}").headers
    assert bare.post("/api/window").status_code == 403


def test_the_window_pass_is_useless_anywhere_else(eng, web):
    """Cookies on 127.0.0.1 reach every local program. The pass must not live there, nor work there."""
    c = {"Cookie": f"peira_window={eng.pass_}"}
    assert TestClient(web.app, base_url="http://127.0.0.1:4777", headers=c).get("/api/state").status_code == 401
    x = TestClient(web.app, base_url="http://127.0.0.1:4777", follow_redirects=False).get("/t/some-trail"); assert x.status_code == 307 and x.headers["location"] == "http://peira.localhost:4777/t/some-trail" and "set-cookie" not in x.headers
    w = TestClient(web.app, base_url="http://peira.localhost:4777", headers=c); assert w.get("/api/state").status_code == 200
    for site in ("cross-site", "same-site"): assert w.get("/api/state", headers={"Sec-Fetch-Site": site}).status_code == 403
    assert w.post("/api/trails", json={"title": "x"}, headers={"Origin": "http://127.0.0.1:8888"}).status_code == 403


def test_code_only_comes_from_the_interface(eng, web):
    p = web.get("/api/state").headers["content-security-policy"]; scripts = p.split("script-src")[1].split(";")[0]
    assert "'self'" not in scripts and "unsafe-inline" not in scripts and "/assets/" in scripts
    assert web.get("/instruments/map/index.js").headers["content-security-policy"].startswith("sandbox")
    e = web.post("/api/keep/page", json={"doc": eng.ids["The Alpha Book"], "page": 2}).json(); assert web.get("/api/" + e["capture"]).headers["content-security-policy"].startswith("sandbox")


def test_extension_gets_little(eng, web):
    code = web.post("/api/pair/extension").json()["code"]; x = TestClient(web.app, base_url="http://127.0.0.1:4777", headers={"Origin": "chrome-extension://abc"})
    assert x.post("/api/pair/extension/claim", json={"code": "nope"}).status_code == 403
    t = x.post("/api/pair/extension/claim", json={"code": code}).json()["token"]; x.headers["X-Peira-Token"] = t
    assert x.post("/api/pair/extension/claim", json={"code": code}).status_code == 403
    assert x.post("/api/keep/video", json={"url": "https://v.example/1", "title": "V", "second": 5}).status_code == 200
    mine = web.get("/api/recent").json()[0]; assert x.patch(f"/api/events/{mine['id']}", json={"caption": "hi", "trail": "elsewhere"}).json()["caption"] == "hi"
    page = web.post("/api/keep/page", json={"doc": eng.ids["The Alpha Book"], "page": 2}).json(); assert x.patch(f"/api/events/{page['id']}", json={"caption": "no"}).status_code == 403
    assert x.get("/api/trails").status_code == 403 and x.get("/api/search?q=a").status_code == 403


def test_code_guessing_stops(eng, web):
    code = web.post("/api/pair/extension").json()["code"]
    for _ in range(5): web.post("/api/pair/extension/claim", json={"code": "x"})
    assert web.post("/api/pair/extension/claim", json={"code": code}).status_code == 403


def test_trail_flow(eng, web):
    a = eng.ids["The Alpha Book"]; e = web.post("/api/keep/page", json={"doc": a, "page": 6}).json()
    assert web.patch(f"/api/events/{e['id']}", json={"caption": "hello"}).json()["caption"] == "hello"
    t = web.get("/api/trails").json()[0]; assert t["counts"]["kept"] == 1 and web.get(t["cover"]).headers["content-type"] == "image/jpeg"
    assert web.get(f"/api/trails/{t['slug']}").json()["sessions"][0]["events"][0]["id"] == e["id"]
    s = web.get("/api/search", params={"q": "hello"}).json(); assert s["results"][0]["snippet_html"].startswith("<mark>hello</mark>")
    assert web.get(f"/api/library/{a}/page/6.png?w=300").content[:4] == b"\x89PNG" and web.get(f"/api/library/{a}/file").content[:4] == b"%PDF"
    assert web.get("/api/library/nope/file").status_code == 404 and web.get("/api/nothing").status_code == 404
    assert web.get("/api/search", params={"q": '"; drop* (', "since": "2020-01-01T00:00:00+05:30"}).status_code == 200


def test_snippets_are_safe(eng, web):
    t = web.post("/api/trails", json={"title": "X"}).json()["slug"]; web.post("/api/notes", json={"trail": t, "text": "<img src=x onerror=alert(1)> robin"})
    assert "<img" not in web.get("/api/search?q=robin").json()["results"][0]["snippet_html"]


def test_bench_runs_python(eng, web):
    s = web.post("/api/benches", json={"title": "Try"}).json()["slug"]
    heard = []; eng.lab.listeners.append(heard.append)
    def run(src, **k):
        heard.clear(); web.post(f"/api/benches/{s}/run", json={"cell": "c1", "source": src, **k})
        for _ in range(600):
            if any(m.get("part") == "done" for m in heard): return [m for m in heard if m["type"] == "run"]
            time.sleep(.05)
        raise AssertionError(heard)
    assert any("ZeroDivision" in m.get("text", "") for m in run("1/0"))
    assert any(m.get("text") == "42" for m in run("6*7", beside={"doc": eng.ids["The Beta Book"], "page": 2}))
    run("import peira_track; peira_track.log(1, loss=.5)"); assert web.post("/api/instruments/training-view/data", json={"params": {"bench": s}}).json()["rows"][0]["loss"] == .5
    pic = run("import matplotlib; matplotlib.use('module://matplotlib_inline.backend_inline')\nimport matplotlib.pyplot as p\np.plot([1,2]); p.show()"); assert any(m.get("part") == "image" for m in pic), pic
    out = web.get(f"/api/benches/{s}").json()["outputs"]["c1"]; assert out["images"]
    kinds = [e["kind"] for e in eng.lab.events()]; assert "broke" in kinds and any(e["trail"] == "the-beta-book" for e in eng.lab.events())


def test_bench_versions(eng, web):
    s = web.post("/api/benches", json={"title": "V"}).json()["slug"]; c = {"nodes": [{"id": "n1", "type": "text", "x": 0, "y": 0, "width": 9, "height": 9, "text": "one"}], "edges": []}
    web.put(f"/api/benches/{s}", json={"canvas": c, "cells": {"c1": "x=1"}}); eng.benches._version(eng.benches.dir(s), eng.benches.get(s), force=True)
    web.put(f"/api/benches/{s}", json={"canvas": {"nodes": [], "edges": []}, "cells": {}}); v = web.get(f"/api/benches/{s}/versions").json()[0]["id"]
    assert web.post(f"/api/benches/{s}/versions/{v}/restore").json()["cells"] == {"c1": "x=1"}
    assert web.put(f"/api/benches/{s}", json={"canvas": c, "cells": {"../evil": "x"}}).status_code == 400


def test_a_saved_instrument_is_noticed(eng, web):
    from pathlib import Path
    made = web.post("/api/instruments", json={"name": "Mine"}).json(); f = Path(made["path"]) / "index.js"; heard = []; eng.lab.listeners.append(heard.append); time.sleep(1.4); heard.clear()
    before = next(i["changed"] for i in web.get("/api/instruments").json() if i["name"] == "mine"); f.write_text(f.read_text() + "\n// saved")
    for _ in range(60):
        if any(m == {"type": "instrument", "name": "mine"} for m in heard): break
        time.sleep(.05)
    else: raise AssertionError(heard)
    assert next(i["changed"] for i in web.get("/api/instruments").json() if i["name"] == "mine") > before
    heard.clear(); time.sleep(1.4); assert not [m for m in heard if m["type"] == "instrument"]  # once, not for ever


def test_a_scene_holds_everything_and_gives_nothing_away(eng, web):
    import peira.server as srv
    if not (srv.WEB / "instrument-frame.html").exists(): pytest.skip("the interface isn't built")
    r = web.post("/api/instruments/map/scene", json={"title": "Road </script><b>north", "state": {"text": "Pella @ 1, 2 | Arrian </script><script>alert(1)</script>", "bench": "my-private-bench"}, "sources": ["Arrian 1.11", " "], "guessed": ["Tyre"],
        "replies": [{"ask": {"bench": "my-private-bench", "n": 1}, "answer": [1]}], "look": {"ground": "rgb(1, 2, 3)"}}).json()
    p = open(r["path"]).read(); assert "my-private-bench" not in p and str(eng.lab.root) not in p and p.count("</script>") == 2 and "<b>north" not in p
    body = json.loads(p.split('id="scene">')[1].split("</script>")[0]); assert body["state"]["published"] is True and body["sources"] == ["Arrian 1.11"] and body["replies"] == [{"ask": {"bench": "", "n": 1}, "answer": [1]}]
    assert "default-src 'none'" in p and "http://" not in p.replace("http://www.w3.org", "") and "https://" not in p.replace(body["source"], "")
    got = web.get(f"/api/scenes/{r['id']}"); assert got.status_code == 200 and got.headers["content-security-policy"].startswith("sandbox allow-scripts;")
    import io; from PIL import Image; b = io.BytesIO(); Image.new("RGB", (4, 4)).save(b, "PNG")
    assert web.put(f"/api/scenes/{r['id']}/still", json={"png": "data:image/png;base64," + base64.b64encode(b.getvalue()).decode()}).json()["path"].endswith("still.png")
    assert web.put(f"/api/scenes/{r['id']}/still", json={"png": "data:text/html;base64,PGI+"}).status_code == 400
    for bad in ("%2e%2e", "..%2fbenches", "nothing"): assert web.get(f"/api/scenes/{bad}").status_code == 404
    assert web.post("/api/instruments/map/scene", json={"state": {"text": "x" * 21_000_000}}).status_code == 400


def test_an_instruments_python_travels_as_answers(eng, web):
    import peira.server as srv
    if not (srv.WEB / "instrument-frame.html").exists(): pytest.skip("the interface isn't built")
    web.post("/api/instruments", json={"name": "Squares"}); r = web.post("/api/instruments/squares/scene", json={"state": {"n": 4}}).json()
    p = open(r["path"]).read(); body = json.loads(p.split('id="scene">')[1].split("</script>")[0]); assert body["state"]["data"][-1] == {"x": 3, "y": 9} and "def data" not in p


def test_agent_door(eng, web):
    assert web.post("/api/agent/run_code", json={"source": "1"}).status_code == 403
    web.put("/api/settings", json={"agent": True}); import threading
    def answer(allow):
        for _ in range(200):
            q = eng.asks.list()
            if q: assert q[0]["detail"] == "print(7*6)"; eng.asks.answer(q[0]["id"], allow); return
            time.sleep(.02)
    for allow in (False, True):
        th = threading.Thread(target=answer, args=(allow,)); th.start(); r = web.post("/api/agent/run_code", json={"agent": "claude", "source": "print(7*6)"}); th.join()
        assert r.status_code == (200 if allow else 403)
    assert r.json()["text"].strip() == "42" and eng.lab.events()[-1]["by"] == "agent:claude"


def test_an_agent_cannot_hide_what_it_runs(eng, web):
    from peira.asks import in_plain_sight
    web.put("/api/settings", json={"agent": True}); assert web.post("/api/agent/run_code", json={"source": "#" * 20001}).status_code == 400 and not eng.asks.list()
    assert in_plain_sight("a\u202eb\u200b\tc\n") == "a⟨U+202E⟩b⟨U+200B⟩\tc\n"


def test_traces_and_finding_in_a_book(eng, web):
    a = eng.ids["The Alpha Book"]
    for p in (4, 9): web.post("/api/keep/page", json={"doc": a, "page": p, "selection": "a marked line"})
    for p in (5, 6, 7): web.post("/api/read", json={"doc": a, "page": p, "seconds": 40})
    t = web.get("/api/trails").json()[0]; tr = t["traces"][0]; assert tr["kept"] == [4, 9] and tr["read"] == [[5, 7]] and tr["at"] == 7 and t["said"]["text"] == "a marked line" and t["spot"]["page"]
    assert next(d for d in web.get("/api/library").json() if d["id"] == a)["trace"]["kept"] == [4, 9]
    word = next(w for w in eng.lib.text(a, 6).split() if w.isalpha() and len(w) > 7); r = web.get(f"/api/library/{a}/find", params={"q": word}).json()["pages"]; assert 6 in [x["page"] for x in r] and "<mark>" in r[0]["snippet_html"]
    assert web.patch(f"/api/trails/{t['slug']}", json={"ground": 3}).json()["ground"] == 3 and web.patch(f"/api/trails/{t['slug']}", json={"ground": 77}).json()["ground"] == 3


def test_tab_link(eng, web):
    p = web.post("/api/pair/tab").json(); assert p["qr_svg"].startswith("<svg"); d, k = eng.tab.pair["device"], eng.tab.key(); time.sleep(.6)
    def send(path, head, pic=b"", key=k):
        body = seal(key, f"{d}|{path}", json.dumps({"t": time.time() * 1000, "id": str(uuid.uuid4()), **head}).encode() + b"\n" + pic)
        r = urllib.request.Request(f"http://127.0.0.1:{eng.tab.port}{path}", data=body, headers={"X-Peira-Device": d})
        with urllib.request.build_opener(urllib.request.ProxyHandler({})).open(r, timeout=30) as f: return json.loads(unseal(k, f"{d}|{path}|answer", f.read()))
    assert "Samsung Notes" in send("/tab/hello", {"name": "", "app": "", "taken": ""})["apps"] and web.get("/api/state").json()["tab"]["paired"]
    im = shot(eng.lib.render(eng.ids["The Alpha Book"], 8, 1000)); h = {"id": "one", "name": "Screenshot_20260622-121052_Samsung Notes.jpg", "app": "Samsung Notes", "taken": "2026-06-22T12:10:52+05:30"}
    assert send("/tab/keep", h, im)["page"] == 8; assert send("/tab/keep", h, im)["page"] == 8 and len(eng.lab.events()) == 1
    assert send("/tab/keep", {"name": "Screenshot_20260622-121052_WhatsApp.jpg", "app": "WhatsApp"}, im)["skipped"]
    words = " ".join(eng.lib.text(eng.ids["The Beta Book"], 5).split()[20:60]); assert send("/tab/keep", {"name": "", "text": words})["page"] == 5
    with pytest.raises(urllib.error.HTTPError): send("/tab/hello", {}, key=os.urandom(32))
    with pytest.raises(urllib.error.HTTPError): send("/tab/hello", {"t": 1000})


def test_same_crypto_as_the_tab():
    v = json.loads((ROOT / "tab-app/core/src/test/resources/vectors.json").read_text()); key = bytes.fromhex(v["key_hex"]); assert v["cases"]
    for c in v["cases"]:
        body = seal(key, c["aad"], bytes.fromhex(c["plaintext_hex"]), bytes.fromhex(c["nonce_hex"])); assert body.hex() == c["body_hex"]
        assert unseal(key, c["aad"], body).hex() == c["plaintext_hex"]
