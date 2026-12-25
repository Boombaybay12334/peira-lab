"""The only door that opens towards the home network, and only while a tab is paired. Everything on it is encrypted
with a key that travels inside the QR code, never over the network."""
from __future__ import annotations
import asyncio, base64, json, os, secrets, socket, threading, time
from datetime import datetime
import io, segno, uvicorn
from urllib.parse import quote
from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from fastapi import FastAPI, Request, Response
from fastapi.concurrency import run_in_threadpool
from .catcher import Catcher
from .config import iso, read_json, write_atomic
from .store import Lab

PORT = 4778
MAX_AGE = 14 * 86400 * 1000
MAX_BODY = 25_000_000


def seal(key: bytes, aad: str, plain: bytes, nonce: bytes | None = None) -> bytes:
    nonce = nonce or os.urandom(12)
    return nonce + AESGCM(key).encrypt(nonce, plain, aad.encode())


def unseal(key: bytes, aad: str, body: bytes) -> bytes:
    return AESGCM(key).decrypt(body[:12], body[12:], aad.encode())


def addresses() -> list[str]:
    out = []
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM); s.connect(("192.0.2.1", 9)); out.append(s.getsockname()[0]); s.close()
    except OSError: pass
    try: out += [a[4][0] for a in socket.getaddrinfo(socket.gethostname(), None, socket.AF_INET)]
    except OSError: pass
    return list(dict.fromkeys(a for a in out if not a.startswith("127.")))


class TabLink:
    def __init__(self, lab: Lab, catcher: Catcher, port: int = PORT):
        self.lab, self.catcher, self.port = lab, catcher, port
        self.file = lab.root / ".lab/pair.json"; self.pair = read_json(self.file, {})
        self.server: uvicorn.Server | None = None; self.zc = None; self.lock = threading.Lock()
        self.app = self._app()

    def new_code(self) -> dict:
        self.stop()
        self.pair = {"device": secrets.token_hex(6), "key": base64.urlsafe_b64encode(os.urandom(32)).decode().rstrip("="), "last_seen": None, "ids": []}
        self._save(); self.start()
        uri = f"peira://pair?h={','.join(addresses())}&p={self.port}&d={self.pair['device']}&k={self.pair['key']}&n={quote(socket.gethostname())}"
        b = io.BytesIO(); segno.make(uri, error="m").save(b, kind="svg", scale=6, border=3, dark="#1b100b", light="#f7eedd", xmldecl=False)
        return {"qr_svg": b.getvalue().decode(), "address": f"{(addresses() or ['no network'])[0]}:{self.port}", "expires": None}

    def forget(self):
        self.stop(); self.pair = {}; self._save()

    def _save(self):
        write_atomic(self.file, json.dumps(self.pair)); self.file.chmod(0o600)

    def state(self) -> dict:
        return {"paired": bool(self.pair.get("last_seen")), "waiting": bool(self.pair) and not self.pair.get("last_seen"), "last_seen": self.pair.get("last_seen"), "name": self.pair.get("name")}

    def start(self):
        if not self.pair or self.server: return
        self.server = uvicorn.Server(uvicorn.Config(self.app, host="0.0.0.0", port=self.port, log_level="warning", access_log=False,
                                                   limit_concurrency=16, timeout_keep_alive=5, h11_max_incomplete_event_size=16384))
        self.server.install_signal_handlers = lambda: None
        threading.Thread(target=self.server.run, name="tab", daemon=True).start()
        try:
            from zeroconf import ServiceInfo, Zeroconf
            self.zc = Zeroconf(); self.zc.register_service(ServiceInfo("_peira._tcp.local.", f"peira-{self.pair['device']}._peira._tcp.local.", port=self.port,
                parsed_addresses=addresses(), properties={"d": self.pair["device"]}), cooperating_responders=True)
        except Exception: self.zc = None  # finding the laptop by itself is a help, not a need

    def stop(self):
        if self.server:
            self.server.should_exit = True
            for _ in range(40):
                if not self.server.started: break
                time.sleep(0.05)
                if getattr(self.server, "servers", None) and not any(s.is_serving() for s in self.server.servers): break
            self.server = None
        if self.zc:
            threading.Thread(target=self.zc.close, daemon=True).start(); self.zc = None

    def _app(self) -> FastAPI:
        app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)

        async def take(req: Request, path: str) -> tuple[dict, bytes] | None:
            if not self.pair or req.headers.get("x-peira-device") != self.pair["device"]: return None
            # Until the seal is checked this could be anyone on the network: read little, and not for long.
            try:
                if int(req.headers.get("content-length") or 0) > MAX_BODY: return None
                body = bytearray()
                async with asyncio.timeout(90):
                    async for chunk in req.stream():
                        body += chunk
                        if len(body) > MAX_BODY: return None
            except (ValueError, TimeoutError): return None
            body = bytes(body)
            try:
                plain = unseal(self.key(), f"{self.pair['device']}|{path}", body)
                head, _, rest = plain.partition(b"\n"); h = json.loads(head)
                if abs(time.time() * 1000 - float(h["t"])) > MAX_AGE: return None
                return h, rest
            except (InvalidTag, ValueError, KeyError, TypeError): return None

        def answer(path: str, data: dict) -> Response:
            return Response(seal(self.key(), f"{self.pair['device']}|{path}|answer", json.dumps(data).encode()), media_type="application/octet-stream")

        def seen(h):
            first = not self.pair.get("last_seen")
            self.pair["last_seen"] = iso(); self.pair["name"] = str(h.get("device") or self.pair.get("name") or "Your tab")[:60]; self._save()
            if first: self.lab.tell(type="tab", paired=True)

        @app.post("/tab/hello")
        async def hello(req: Request):
            r = await take(req, "/tab/hello")
            if not r: return Response(status_code=404)
            seen(r[0])
            return answer("/tab/hello", {"ok": True, "name": socket.gethostname(), "apps": self.lab.settings["reading_apps"], "send_all_apps": self.lab.settings["send_all_apps"]})

        @app.post("/tab/keep")
        async def keep(req: Request):
            r = await take(req, "/tab/keep")
            if not r: return Response(status_code=404)
            h, pic = r; id = str(h.get("id"))
            old = next((x for x in self.pair["ids"] if x["id"] == id), None)
            if not old:
                res = await run_in_threadpool(self._keep, h, pic)
                old = {"id": id, **res}
                with self.lock: self.pair["ids"] = (self.pair["ids"] + [old])[-3000:]
            seen(h)
            return answer("/tab/keep", {"ok": True, **old})
        return app

    def key(self) -> bytes:
        k = self.pair["key"]; return base64.urlsafe_b64decode(k + "=" * (-len(k) % 4))

    def _keep(self, h: dict, pic: bytes) -> dict:
        try: taken = datetime.fromisoformat(h["taken"]).astimezone() if h.get("taken") else None
        except ValueError: taken = None
        if h.get("text") and not pic: return self.catcher.words_kept(str(h["text"])[:20000], app=h.get("app"), taken=taken)
        try:
            r = self.catcher.picture(pic, name=str(h.get("name") or ""), app=h.get("app") or None, taken=taken, origin="tab", caption=str(h.get("caption") or "")[:2000])
        except Exception:
            return {"placed": False, "problem": "The laptop couldn't open this picture."}
        e = r.get("event")
        if e: return {"placed": True, "title": e["source"].get("title"), "page": e["source"].get("page")}
        if "skipped" in r: return {"placed": False, "skipped": True}
        return {"placed": False}
