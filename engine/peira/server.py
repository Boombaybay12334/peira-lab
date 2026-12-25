"""The engine's address on this laptop: 127.0.0.1:4777. Everything needs the token."""
from __future__ import annotations
import asyncio, hmac, io, json, os, re, secrets, signal, shutil, tarfile, tempfile, time
from contextlib import asynccontextmanager
from datetime import datetime, timedelta
from pathlib import Path
from fastapi import Body, FastAPI, File, Form, HTTPException, Request, UploadFile
from fastapi.concurrency import run_in_threadpool as pool
from fastapi.responses import FileResponse, JSONResponse, RedirectResponse, Response, StreamingResponse
from . import __version__, export as exporter
from .asks import Asks
from .bench import Benches
from .catcher import PICTURES, Catcher
from .config import iso, now, read_json, token as get_token, write_atomic
from .instruments import Instruments
from .keep import Keeper
from .library import Library
from .review import Review
from .scene import Scenes
from .search import Meaning, Search
from .store import Lab, NotFound, new_id, when
from .tablink import TabLink

PORT = 4777
WEB = Path(__file__).parent / "web"
# The window lives at its own name. Cookies are shared between every program on 127.0.0.1, whatever its port, so a
# cookie there would be handed to any other local server the person opens. At peira.localhost it reaches only the Lab.
WINDOW = "peira.localhost"


def csp(home: str) -> str:
    """Code may only come from the built interface: never from an instrument's folder, an upload or a kept picture."""
    code = f"{home}/assets/ {home}/pdfjs/"
    return (f"default-src 'none'; script-src {code} 'wasm-unsafe-eval'; worker-src {code}; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; "
            f"connect-src 'self'; frame-src {home}/instrument-frame.html {home}/api/scenes/; base-uri 'none'; form-action 'none'; frame-ancestors 'none'")


LOOK_ONLY = {"Content-Security-Policy": "sandbox; default-src 'none'; style-src 'unsafe-inline'"}  # for files that came from elsewhere

# An instrument may run its own code and draw. It has no network, no cookies and no way into the page around it.
FRAME_CSP = "sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline' blob: data:; style-src 'unsafe-inline'; img-src data: blob:; frame-ancestors 'self'"


def backup(lab: Lab, why: str = "manual") -> Path:
    """Everything except the index, which can be rebuilt, and earlier backups."""
    d = lab.root.parent / f"{lab.root.name}-backups"; d.mkdir(exist_ok=True); d.chmod(0o700)
    f = d / f"{now():%Y%m%d-%H%M%S}-{why}.tar.gz"; tmp = f.with_suffix(".part"); tmp.touch(0o600)
    with lab.lock, tarfile.open(tmp, "w:gz", compresslevel=3) as t:
        t.add(lab.root, arcname=lab.root.name, filter=lambda i: None if "/.lab/index.db" in i.name or "/.lab/model" in i.name else i)
    tmp.rename(f); f.chmod(0o600)
    for kind, most in (("auto", 8), ("update", 5)):
        for old in sorted(d.glob(f"*-{kind}.tar.gz"))[:-most]: old.unlink()
    return f


class Engine:
    def __init__(self, root: Path | None = None, port: int = PORT, tab_port: int | None = None):
        self.lab = Lab(root); self.port = port; self.token = get_token(self.lab.root); self.lib = Library(self.lab)
        self.catcher = Catcher(self.lab, self.lib); self.keeper = Keeper(self.lab, self.lib); self.meaning = Meaning(self.lab, self.lib)
        self.search = Search(self.lab, self.lib, self.meaning); self.benches = Benches(self.lab, self.lib); self.instruments = Instruments(self.lab); self.scenes = Scenes(self.lab, self.instruments, WEB)
        self.review = Review(self.lab); self.asks = Asks(self.lab); self.tab = TabLink(self.lab, self.catcher, **({"port": tab_port} if tab_port else {}))
        self.ext_file = self.lab.root / ".lab/extension.json"; self.ext = read_json(self.ext_file, {}); self.claim: dict | None = None
        self.codes: dict[str, float] = {}  # one-time codes that open a window
        self.pass_ = hmac.new(self.token.encode(), b"window", "sha256").hexdigest()

    def code(self) -> str:
        """Opens one window, once, within a minute. The real token never appears in an address or in the list of running programs."""
        self.codes = {c: t for c, t in self.codes.items() if t > time.time()}
        c = secrets.token_urlsafe(24); self.codes[c] = time.time() + 60; return c

    def up(self):
        self.waiting(); self.lib.start(); self.catcher.watch(); self.instruments.watch(); self.meaning.start(); self.tab.start()
        d = self.lab.root.parent / f"{self.lab.root.name}-backups"; last = max((p.stat().st_mtime for p in d.glob("*.tar.gz")), default=0) if d.exists() else 0
        if self.lab.trail_slugs() and time.time() - last > 7 * 86400: backup(self.lab, "auto")

    def waiting(self):
        """Runs made with `peira run` while the Lab was off."""
        from .code import keep_run
        for f in sorted((self.lab.root / ".lab/waiting").glob("*.json")):
            b = read_json(f, None)
            if b: keep_run(self.lab, self.lab.trail_for(f"project:{b['project_path']}", b["project"], "project")["slug"], b["key"], b["source"], b["output"], b["error"], b["seconds"], title=b["title"], where=b["where"])
            f.unlink(missing_ok=True)

    async def down(self):
        self.catcher.stop(); self.instruments.stop(); self.lib.stop(); self.meaning._stop = True; self.meaning.wake.set(); self.tab.stop(); await self.benches.close()

    def state(self) -> dict:
        import shutil as sh
        ok = bool(sh.which("tesseract"))
        return {"version": __version__, "library": len(self.lib.docs), "trails": len(self.lab.trail_slugs()), "tray": len(self.catcher.tray()), "meaning_search": self.meaning.status == "ready",
                "meaning_status": self.meaning.status, "tab": self.tab.state(), "extension": {"paired": bool(self.ext.get("token")), "last_seen": self.ext.get("last_seen")},
                "screenshots_dir": self.lab.settings["screenshots_dir"], "skipped_today": self.catcher.skipped.get(f"{now():%Y-%m-%d}", 0), "agent": self.lab.settings["agent"], "running": self.benches.running(),
                "reader_ok": ok, "reader_help": "" if ok else "Pictures can't be read yet. In a terminal: sudo pacman -S tesseract tesseract-data-eng"}


def make_app(eng: Engine) -> FastAPI:
    lab, lib = eng.lab, eng.lib

    @asynccontextmanager
    async def life(app):
        await pool(eng.up); yield; await eng.down()
    app = FastAPI(title="Peira Lab", lifespan=life, docs_url=None, redoc_url=None, openapi_url=None)
    hosts = {f"127.0.0.1:{eng.port}", f"localhost:{eng.port}"}; window = f"{WINDOW}:{eng.port}"; home = f"http://{window}"; policy = csp(home)
    same = lambda a, b: bool(a and b) and hmac.compare_digest(a.encode(), b.encode())
    no = lambda why, code=403: JSONResponse({"detail": why}, code)
    EXT = {"/api/keep/web", "/api/keep/video", "/api/read/web", "/api/sites", "/api/state"}

    @app.middleware("http")
    async def door(req: Request, go):
        r = await guard(req, go)
        r.headers["X-Content-Type-Options"] = "nosniff"; r.headers["Referrer-Policy"] = "no-referrer"; r.headers["X-DNS-Prefetch-Control"] = "off"
        r.headers["Cross-Origin-Opener-Policy"] = "same-origin"; r.headers["Permissions-Policy"] = "camera=(), microphone=(), geolocation=(), display-capture=()"
        r.headers.setdefault("Content-Security-Policy", policy); r.headers.setdefault("Cross-Origin-Resource-Policy", "same-origin"); r.headers.setdefault("Cache-Control", "no-store")
        return r

    async def guard(req: Request, go):
        host = req.headers.get("host"); path = req.url.path; origin = req.headers.get("origin"); head = req.headers.get("x-peira-token")
        if host != window and host not in hosts: return no("The Lab only answers to this computer.")
        if origin and origin != home and not (origin.startswith(("chrome-extension://", "moz-extension://")) and (head or path == "/api/pair/extension/claim")): return no("Websites can't talk to the Lab.")
        private = path.startswith(("/api", "/instruments/"))
        # The window: a cookie, only at the Lab's own name, and only for requests that its own pages make.
        if host == window and req.headers.get("sec-fetch-site", "none") not in ("same-origin", "none") and (private or req.method != "GET"): return no("Websites can't talk to the Lab.")
        if host != window and not private:
            if req.method == "GET": return RedirectResponse(home + path + (f"?{req.url.query}" if req.url.query else ""), 307)
        if path == "/" and (c := req.query_params.get("code")):
            r = RedirectResponse("/", 303)
            if eng.codes.pop(c, 0) > time.time(): r.set_cookie("peira_window", eng.pass_, httponly=True, samesite="strict", max_age=400 * 86400)
            return r
        if path == "/api/pair/extension/claim": return await go(req)
        if head and same(head, eng.ext.get("token")):
            if int(req.headers.get("content-length") or 0) > 40_000_000 or "chunked" in req.headers.get("transfer-encoding", ""): return no("That is too big to keep.", 413)
            if req.method == "GET" and path == "/api/settings": return JSONResponse({"theme": lab.settings["theme"]})
            req.state.extension = True; eng.ext["last_seen"] = iso()
            return await go(req) if path in EXT or path.startswith("/api/events/") and req.method == "PATCH" else no("The extension can't do that.")
        owner = same(head, eng.token) or host == window and same(req.cookies.get("peira_window"), eng.pass_)
        if not owner and private: return no("Open the Lab with: peira open", 401)
        if not owner and path == "/":
            return Response("<!doctype html><meta charset=utf-8><title>Peira Lab</title><body style='background:#3a2519;color:#f1e4ce;font:20px/1.5 serif;display:grid;place-content:center;height:90vh;text-align:center'>"
                            "<p>To open the Lab in this browser, type <b>peira open</b> in a terminal, once.</p><p><a style='color:#e8a063' href='/'>I've done that already</a></p>", 401, media_type="text/html")
        return await go(req)

    @app.exception_handler(NotFound)
    async def nf(_, ex): return JSONResponse({"detail": str(ex)}, 404)
    @app.exception_handler(ValueError)
    async def ve(_, ex): return JSONResponse({"detail": str(ex)}, 400)
    @app.exception_handler(PermissionError)
    async def pe(_, ex): return JSONResponse({"detail": str(ex)}, 403)

    @app.post("/api/window")
    def new_window(req: Request):
        if not same(req.headers.get("x-peira-token"), eng.token): raise PermissionError("Only the peira command can do this.")
        return {"url": f"{home}/?code={eng.code()}"}

    # ---- state and live updates
    @app.get("/api/state")
    def state(): return eng.state()

    @app.get("/api/stream")
    async def stream(req: Request):
        loop = asyncio.get_running_loop(); q: asyncio.Queue = asyncio.Queue(2000)
        def put(m):
            if q.full(): q.get_nowait()
            q.put_nowait(m)
        hear = lambda m: loop.call_soon_threadsafe(put, m)
        lab.listeners.append(hear)
        async def gen():
            try:
                yield ": hello\n\n"
                while not await req.is_disconnected():
                    try: yield f"data: {json.dumps(await asyncio.wait_for(q.get(), 10), ensure_ascii=False)}\n\n"
                    except asyncio.TimeoutError: yield ": still here\n\n"
            finally:
                if hear in lab.listeners: lab.listeners.remove(hear)
        return StreamingResponse(gen(), media_type="text/event-stream", headers={"Cache-Control": "no-store"})

    # ---- trails and moments
    def picture_of(e): return f"/api/{e['capture']}" if e.get("capture") else None

    def trace_of(doc, traces):
        d = lib.docs[doc]; t = traces.get(doc) or {}
        return {"doc": doc, "title": d["title"], "pages": d["pages"], **{k: t.get(k, []) for k in ("kept", "read", "likely")}, "at": t.get("at")}

    def trail_info(slug, traces=None):
        t = lab.trail(slug); es = lab.events(trail=slug); last = es[-1] if es else None; traces = lab.traces() if traces is None else traces
        mine = [e for e in reversed(es) if e["by"] == "you"]
        spot = next((e["source"] for e in mine if not e.get("likely") and (e["source"].get("doc") in lib.docs and e["source"].get("page") or e["source"]["type"] in ("video", "web") and e["source"].get("url") and not e.get("transcript"))), None)
        said = next((e for e in mine if e["marks"] or e["caption"] or e["kind"] == "wrote"), None)
        cover = next((picture_of(e) for e in reversed(es) if e.get("capture")), None)
        if not cover and last and last["source"].get("doc") in lib.docs and last["source"].get("page"): cover = f"/api/library/{last['source']['doc']}/page/{last['source']['page']}.png?w=900"
        n = lambda *k: sum(e["kind"] in k and not e.get("likely") for e in es)
        return {**t, "ground": lab.ground(t), "spot": spot, "said": said and {"text": (said["marks"][0] if said["marks"] else said["caption"] or said["text"])[:400], "page": said["source"].get("page"), "id": said["id"], "mark": bool(said["marks"])},
                "traces": [trace_of(d, traces) for d in t.get("sources", []) if d in lib.docs], "updated": last["ts"] if last else t["created"], "counts": {"kept": n("kept"), "read": n("read"), "watched": n("watched"), "ran": n("ran", "broke", "fixed")}, "cover": cover, "last": last and {k: v for k, v in last.items() if k != "text"} | {"text": last["text"][:400]}}

    @app.get("/api/trails")
    def trails(): traces = lab.traces(); return sorted((trail_info(s, traces) for s in lab.trail_slugs()), key=lambda t: when(t["updated"]), reverse=True)
    @app.post("/api/trails")
    def new_trail(title: str = Body(...), kind: str = Body("topic")): return trail_info(lab.create_trail(title, kind)["slug"])
    @app.patch("/api/trails/{slug}")
    def edit_trail(slug: str, new: dict = Body(...)):
        t = lab.trail(slug)
        if new.get("title", "").strip(): t["title"] = " ".join(new["title"].split())[:160]
        if new.get("kind") in ("book", "course", "topic", "project"): t["kind"] = new["kind"]
        if new.get("ground") in range(6) and not isinstance(new["ground"], bool): t["ground"] = new["ground"]
        lab.save_trail(t); return trail_info(slug)
    @app.delete("/api/trails/{slug}")
    def del_trail(slug: str): lab.delete_trail(slug); return {"ok": True}
    @app.get("/api/trails/{slug}")
    def one_trail(slug: str):
        ss: dict[str, list] = {}
        for e in lab.events(trail=slug): ss.setdefault(e["session"], []).append({**e, "text": e["text"][:3000]})
        out = [{"id": k, "start": v[0]["ts"], "end": v[-1]["ts"], "events": v} for k, v in ss.items()]
        return {"trail": trail_info(slug), "sessions": sorted(out, key=lambda s: when(s["start"]), reverse=True)}
    @app.get("/api/recent")
    def recent(limit: int = 12):
        """The newest things the person kept, from every trail."""
        es = lab.events(kinds=("kept", "watched", "wrote"), newest=True, limit=max(1, min(limit, 60)) * 2)
        return [{**e, "text": e["text"][:400], "trail_title": lab.trail(e["trail"])["title"]} for e in es if e["by"] == "you" and not e.get("transcript")][:max(1, min(limit, 60))]
    @app.get("/api/events/{id}")
    def one(id: str): return lab.event(id)
    @app.patch("/api/events/{id}")
    def edit(id: str, req: Request, new: dict = Body(...)):
        ch = {}
        if getattr(req.state, "extension", False):  # it may finish the caption of what it just kept, and nothing else
            e = lab.event(id); new = {"caption": new.get("caption")}
            if e["source"]["type"] not in ("web", "video") or e["by"] != "you" or now() - when(e["ts"]) > timedelta(days=7): raise PermissionError("The extension can't change that.")
        if isinstance(new.get("caption"), str): ch["caption"] = new["caption"].strip()[:20000]
        if isinstance(new.get("trail"), str): ch["trail"] = new["trail"]
        return lab.change(id, **ch) if ch else lab.event(id)
    @app.delete("/api/events/{id}")
    def gone(id: str): lab.delete(id); return {"ok": True}
    @app.post("/api/events/{id}/files")
    async def more(id: str, file: UploadFile = File(...)):
        e = lab.event(id); raw = await file.read(); ext = Path(file.filename or "").suffix.lower()
        if ext in (".srt", ".vtt", ".txt"): await pool(eng.keeper.add_captions, e["trail"], raw, file.filename, e["source"].get("url")); return lab.event(id)
        if ext not in PICTURES | {".pdf"}: raise ValueError("The Lab can take pictures, PDFs and captions here.")
        def do():
            if ext == ".pdf": return add_upload(raw, file.filename) and lab.event(id)
            from . import ocr; ocr.open_picture(raw)
            f = lab.save_capture(new_id("f"), raw, ext[1:])
            try: words = ocr.read(ocr.open_picture(raw), lab.settings["ocr_language"])
            except ocr.NoReader: words = ""
            return lab.change(id, **({"capture": f} if not e.get("capture") else {"files": [*(e.get("files") or []), f]}), text="\n".join(x for x in (e["text"], words.strip()) if x))
        return await pool(do)
    @app.post("/api/notes")
    def note(trail: str = Body(...), text: str = Body(...)):
        if not text.strip(): raise ValueError("There is nothing to save yet.")
        return lab.add(trail, "wrote", {"type": "note", "title": lab.trail(trail)["title"], "from": "laptop"}, text=text)
    @app.get("/api/captures/{path:path}")
    def capture(path: str):
        p = lab.inside("captures/" + path)
        if not p.is_relative_to((lab.root / "captures").resolve()) or not p.is_file(): raise NotFound("That picture is gone.")
        return FileResponse(p, headers={"Cache-Control": "private, max-age=86400", **LOOK_ONLY})
    @app.post("/api/trails/{slug}/captions")
    async def caps(slug: str, file: UploadFile = File(...), source: str | None = Form(None)): return await pool(eng.keeper.add_captions, slug, await file.read(), file.filename or "captions", source)
    @app.post("/api/trails/{slug}/export")
    def exp(slug: str): return exporter.export(lab, slug)

    # ---- the tray
    @app.get("/api/tray")
    def tray():
        out = []
        for x in reversed(eng.catcher.tray()):
            g = x.get("guess"); near = x.get("near")
            out.append({"id": x["id"], "ts": x["ts"], "app": x["app"], "reason": x["reason"], "caption": x.get("caption", ""), "picture": f"/api/tray/{x['id']}/picture", "text_preview": "",
                        "near": {"trail": near, "title": lab.trail(near)["title"]} if near in lab.trail_slugs() else None, "guess": {**g, "title": lib.docs[g["doc"]]["title"]} if g and g["doc"] in lib.docs else None})
        return out
    @app.get("/api/tray/{id}/picture")
    def tray_pic(id: str): eng.catcher.tray_item(id); return FileResponse(lab.root / f"tray/{id}.jpg", headers={"Cache-Control": "no-store", **LOOK_ONLY})
    @app.post("/api/tray/{id}/place")
    def place(id: str, how: dict = Body(...)): return eng.catcher.place(id, **{k: how.get(k) for k in ("trail", "new_trail_title", "doc", "page", "caption")})
    @app.delete("/api/tray/{id}")
    def untray(id: str): eng.catcher.drop(id); return {"ok": True}
    @app.post("/api/pictures")
    async def drop_in(file: UploadFile = File(...), trail: str | None = Form(None)):
        r = await pool(lambda raw: eng.catcher.picture(raw, name=file.filename or "", origin="upload", trail=trail or None), await file.read()); return r

    # ---- the library
    def add_upload(raw: bytes, name: str | None):
        f = lab.root / "library/files" / (Path(name or "document.pdf").name.lstrip(".") or "document.pdf"); n = 2; base = f.stem
        while f.exists(): f = f.with_stem(f"{base} {n}"); n += 1
        write_atomic(f, raw); a, s = lib.add(f)
        if not a: f.unlink(missing_ok=True)
        return {"added": a, "skipped": s}
    @app.get("/api/library")
    def library():
        traces = lab.traces(); out = []
        for d in lib.docs.values():
            p = lib.public(d); out.append({**p, "trace": trace_of(d["id"], traces), "last": (traces.get(d["id"]) or {}).get("ts"), "ground": lab.ground(lab.trail(p["trail"])) if p["trail"] else 1})
        return out
    @app.post("/api/library")
    async def add(req: Request):
        if req.headers.get("content-type", "").startswith("multipart/"):
            f = (await req.form()).get("file")
            if f is None: raise ValueError("No file arrived.")
            return await pool(add_upload, await f.read(), f.filename)
        p = str((await req.json()).get("path", "")).strip().removeprefix("file://").strip("'\"")
        if not p: raise ValueError("Give the path of a PDF, or of a folder with PDFs.")
        if Path(p).expanduser().resolve() in (Path.home(), Path("/")): raise ValueError("That folder is too big. Choose the folder your books are in.")
        a, s = await pool(lib.add, Path(p)); return {"added": a, "skipped": s}
    @app.patch("/api/library/{id}")
    def ren(id: str, title: str = Body(..., embed=True)): return lib.rename(id, title)
    @app.delete("/api/library/{id}")
    def forget(id: str): lib.forget(id); return {"ok": True}
    @app.get("/api/library/{id}/file")
    def pdf(id: str):
        p = Path(lib.get(id)["path"])
        if not p.exists(): raise NotFound(f"The original file has moved: {p}")
        return FileResponse(p, media_type="application/pdf", headers={"Cache-Control": "private, max-age=3600"})
    @app.get("/api/library/{id}/page/{n}.png")
    def png(id: str, n: int, w: int = 900):
        b = io.BytesIO(); lib.render(id, n, max(80, min(w, 2400))).save(b, "PNG", compress_level=3); return Response(b.getvalue(), media_type="image/png", headers={"Cache-Control": "private, max-age=86400"})
    @app.get("/api/library/{id}/page/{n}/text")
    def ptext(id: str, n: int): return {"text": lib.text(id, n)}
    @app.get("/api/library/{id}/find")
    def in_book(id: str, q: str): return eng.search.inside(id, q[:200])

    # ---- keeping from the laptop
    @app.post("/api/read")
    def read(b: dict = Body(...)): return eng.keeper.read(b["doc"], int(b["page"]), b.get("seconds", 0)) or {"ok": True}
    @app.post("/api/keep/page")
    def kp(b: dict = Body(...)): return eng.keeper.page(b["doc"], int(b["page"]), b.get("selection"), b.get("caption") or "")
    @app.post("/api/keep/web")
    def kw(b: dict = Body(...)): return eng.keeper.web(b["url"], b.get("title"), b.get("text"), b.get("selection"), b.get("scroll", 0), b.get("picture"), b.get("caption") or "")
    @app.post("/api/keep/video")
    def kv(b: dict = Body(...)): return eng.keeper.video(b["url"], b.get("title"), b.get("second", 0), b.get("course"), b.get("duration"), b.get("captions"), b.get("picture"), b.get("blocked"), b.get("caption") or "")
    @app.post("/api/read/web")
    def rw(b: dict = Body(...)): return eng.keeper.web_read(b["url"], b.get("title"), b.get("text"), b.get("scroll", 0), b.get("seconds", 0))
    @app.get("/api/sites")
    def sites(): return {"sites": lab.settings["sites"]}
    @app.put("/api/sites")
    def set_sites(sites: list[str] = Body(..., embed=True)): return {"sites": lab.settings.update({"sites": sorted({s.strip().lower() for s in sites if s.strip()})})["sites"]}

    # ---- finding
    @app.get("/api/search")
    def find(q: str, trail: str | None = None, since: str | None = None, limit: int = 20):
        s = None
        if since:
            try: s = when(since.replace(" ", "+"))
            except ValueError: raise ValueError("That isn't a date.")
        return eng.search(q[:400], trail or None, s, max(1, min(limit, 60)))
    @app.get("/api/review")
    def rev(): return eng.review.due()
    @app.post("/api/review/{id}")
    def revd(id: str, answer: str = Body(..., embed=True)): eng.review.answer(id, answer); return {"ok": True}

    # ---- benches
    @app.get("/api/benches")
    def benches(): return eng.benches.list()
    @app.post("/api/benches")
    def nb(title: str = Body(..., embed=True)): return eng.benches.create(title)
    @app.get("/api/benches/{slug}")
    def gb(slug: str): return eng.benches.get(slug)
    @app.put("/api/benches/{slug}")
    def pb(slug: str, b: dict = Body(...)): return eng.benches.save(slug, b.get("canvas") or {}, b.get("cells") or {}, b.get("title"))
    @app.delete("/api/benches/{slug}")
    async def db_(slug: str): d = eng.benches.dir(slug); await eng.benches.restart(slug, False); shutil.rmtree(d); return {"ok": True}
    @app.get("/api/benches/{slug}/versions")
    def vb(slug: str): return eng.benches.versions(slug)
    @app.post("/api/benches/{slug}/versions/{id}/restore")
    def rb(slug: str, id: str): return eng.benches.restore(slug, id)
    @app.post("/api/benches/{slug}/run")
    async def run(slug: str, b: dict = Body(...)):
        eng.benches.dir(slug); src = str(b.get("source", "")); cell = str(b.get("cell", "cell"))
        rid = new_id("r"); task = asyncio.create_task(eng.benches.run(slug, cell, src, b.get("beside"), run=rid))
        def end(t):
            if not t.cancelled() and t.exception(): lab.tell(type="run", bench=slug, cell=cell, run=rid, part="error", text=str(t.exception()), name="Lab"); lab.tell(type="run", bench=slug, cell=cell, run=rid, part="done", seconds=0, error=True)
        task.add_done_callback(end); eng.__dict__.setdefault("tasks", set()).add(task); task.add_done_callback(eng.tasks.discard)
        return {"run": rid}
    @app.post("/api/benches/{slug}/interrupt")
    async def stop(slug: str): await eng.benches.interrupt(slug); return {"ok": True}
    @app.post("/api/benches/{slug}/restart")
    async def again(slug: str): eng.benches.dir(slug); await eng.benches.restart(slug); return {"ok": True}
    @app.get("/api/environments")
    def envs(bench: str | None = None):
        cur = eng.benches.get(bench)["python"] if bench else None; es = eng.benches.environments()
        return [{**e, "current": e["path"] == (cur or es[0]["path"])} for e in es]
    @app.put("/api/benches/{slug}/environment")
    async def setenv(slug: str, path: str = Body(..., embed=True)): await eng.benches.set_python(slug, path); return {"ok": True}

    # ---- instruments
    @app.get("/api/instruments")
    def ins(): return eng.instruments.list()
    @app.post("/api/instruments")
    def mk(name: str = Body(..., embed=True)): return eng.instruments.create(name)
    @app.get("/instruments/{name}/{file:path}")
    def insf(name: str, file: str): return FileResponse(eng.instruments.file(name, file), headers={"Cache-Control": "no-cache", **LOOK_ONLY})
    @app.post("/api/instruments/{name}/data")
    def insd(name: str, params: dict | None = Body(default=None, embed=True)): return eng.instruments.data(name, params or {})
    @app.post("/api/instruments/{name}/scene")
    def scene(name: str, b: dict = Body(...)): return eng.scenes.make(name, b.get("state") or {}, b.get("title") or "", b.get("sources"), b.get("guessed"), b.get("replies"), b.get("theme") or "dusk", b.get("look"))
    @app.get("/api/scenes/{id}")
    def scene_page(id: str): return FileResponse(eng.scenes.dir(id) / "scene.html", headers={"Cache-Control": "no-store", "Content-Security-Policy": FRAME_CSP + "; font-src data:"})
    @app.put("/api/scenes/{id}/still")
    def scene_still(id: str, png: str = Body(..., embed=True)): return eng.scenes.still(id, png)

    # ---- agent questions, settings, pairing, backup
    @app.get("/api/asks")
    def asks(): return eng.asks.list()
    @app.post("/api/asks/{id}")
    def ans(id: str, allow: bool = Body(..., embed=True)): eng.asks.answer(id, allow); return {"ok": True}
    @app.get("/api/settings")
    def gs(): return lab.settings.data
    @app.put("/api/settings")
    def ps(new: dict = Body(...)):
        d = str(new.get("screenshots_dir") or "").strip().removeprefix("file://")
        if d and not Path(d).expanduser().is_dir(): raise ValueError("There is no folder at that path.")
        if "screenshots_dir" in new: new["screenshots_dir"] = d
        out = lab.settings.update(new)
        if "meaning_search" in new and new["meaning_search"] and not eng.meaning.thread: eng.meaning.start()
        return out
    @app.post("/api/meaning/download")
    async def dl():
        if await pool(eng.meaning.load, True): eng.meaning.start(); return {"ok": True}
        raise ValueError("The search model couldn't be downloaded. Check the internet connection and try again.")
    @app.post("/api/pair/tab")
    def pt(): return eng.tab.new_code()
    @app.delete("/api/pair/tab")
    def upt(): eng.tab.forget(); return {"ok": True}
    @app.post("/api/pair/extension")
    def pe_(): eng.claim = {"code": f"{secrets.randbelow(10**6):06d}", "until": time.time() + 120, "tries": 5}; return {"code": eng.claim["code"], "seconds": 120}
    @app.post("/api/pair/extension/claim")
    def cl(code: str = Body(..., embed=True)):
        c = eng.claim
        if not c or time.time() > c["until"] or c["tries"] <= 0: raise HTTPException(403, "This code has run out. Make a new one in the Lab's settings.")
        c["tries"] -= 1
        if not same(code.strip(), c["code"]): raise HTTPException(403, "That isn't the code.")
        eng.claim = None; eng.ext = {"token": secrets.token_urlsafe(32), "since": iso(), "last_seen": iso()}; write_atomic(eng.ext_file, json.dumps(eng.ext)); eng.ext_file.chmod(0o600)
        lab.tell(type="extension", paired=True); return {"token": eng.ext["token"]}
    @app.post("/api/backup")
    def bk(b: dict | None = Body(default=None)): return {"path": str(backup(lab, "update" if (b or {}).get("why") == "update" else "manual"))}
    @app.post("/api/stop")
    async def quit_(req: Request):
        if not same(req.headers.get("x-peira-token"), eng.token): raise PermissionError("Only the peira command can do this.")
        asyncio.get_running_loop().call_later(0.2, os.kill, os.getpid(), signal.SIGTERM); return {"ok": True}

    # ---- code run in a terminal, and the agent door (both come through the peira command, with the owner's token)
    @app.post("/api/code")
    def code(b: dict = Body(...)):
        from .code import beside_now, keep_run
        bes = beside_now(lab) if b.get("beside", True) else None
        t = bes["trail"] if bes else lab.trail_for(f"project:{b['project_path']}", b["project"], "project")["slug"]
        return keep_run(lab, t, b["key"], b["source"], b.get("output", ""), b.get("error", ""), float(b.get("seconds", 0)), title=b["title"], beside=bes, where=b.get("where"))
    @app.post("/api/agent/{what}")
    async def agent(what: str, b: dict = Body(...)):
        if not lab.settings["agent"]: raise PermissionError("The agent door is closed. The person can open it in the Lab's settings.")
        name = str(b.get("agent") or "agent")[:40]
        if what == "run_code":
            slug = b.get("bench") or ""
            if slug: eng.benches.dir(slug)
            if not await pool(eng.asks.ask, name, what, "Run this code", str(b["source"])): raise PermissionError("The person said no, or didn't answer.")
            slug = slug or next((x["slug"] for x in eng.benches.list() if x["title"] == f"With {name}"), None) or eng.benches.create(f"With {name}")["slug"]
            r = await eng.benches.run(slug, "agent", str(b["source"]), by=f"agent:{name}"); return {k: r[k] for k in ("text", "error", "seconds")} | {"bench": slug}
        if what == "add_to_bench":
            cur = eng.benches.get(b["bench"])
            if not await pool(eng.asks.ask, name, what, f"Put a note on “{cur['title']}”", str(b["text"])): raise PermissionError("The person said no, or didn't answer.")
            cur = eng.benches.get(b["bench"]); c = cur["canvas"]; y = max((n["y"] + n["height"] for n in c.get("nodes", [])), default=0) + 40
            c.setdefault("nodes", []).append({"id": new_id("n"), "type": "text", "x": 0, "y": int(y), "width": 420, "height": 220, "text": f"*Added by {name}*\n\n{b['text']}", "peira": {"by": f"agent:{name}"}})
            eng.benches.save(b["bench"], c, cur["cells"]); lab.tell(type="bench", bench=b["bench"]); return {"ok": True}
        raise NotFound("An agent can't do that.")

    @app.get("/api/{rest:path}")
    def none(rest: str): raise NotFound("There is nothing at this address.")

    # ---- the interface
    @app.get("/{path:path}")
    def web(path: str):
        p = (WEB / path).resolve()
        if path == "instrument-frame.html" and p.is_file(): return FileResponse(p, headers={"Cache-Control": "no-cache", "Content-Security-Policy": FRAME_CSP, "Cross-Origin-Resource-Policy": "cross-origin"})
        if path and p.is_relative_to(WEB.resolve()) and p.is_file(): return FileResponse(p, headers={"Cache-Control": "public, max-age=31536000, immutable" if path.startswith("assets/") else "no-cache"})
        if not (WEB / "index.html").exists(): return Response("The interface hasn't been built. In the project folder: npm --prefix ui ci && npm --prefix ui run build", 503)
        if path and not re.fullmatch(r"[\w/-]+", path): raise NotFound("There is no such file.")
        return FileResponse(WEB / "index.html", headers={"Cache-Control": "no-cache"})
    return app


def serve(root: Path | None = None, port: int = PORT):
    import uvicorn
    os.umask(0o077)  # whatever the Lab writes is for this person only
    eng = Engine(root, port); uvicorn.run(make_app(eng), host="127.0.0.1", port=port, log_level="warning", access_log=False, timeout_graceful_shutdown=3)
