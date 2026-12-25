"""Benches: a surface saved as JSON Canvas, code cells as ordinary .py files, and a real Python behind them."""
from __future__ import annotations
import asyncio, base64, json, os, re, shutil, sys, time
from pathlib import Path
import tempfile
from jupyter_client.kernelspec import KernelSpec
from jupyter_client.manager import AsyncKernelManager
from .code import keep_run, tidy, trivial
from .config import iso, now, read_json, write_atomic
from .library import Library
from .store import Lab, NotFound, new_id, slugify

HELPER = Path(__file__).parent / "helper"
KEEP_VERSIONS = 60


class Benches:
    def __init__(self, lab: Lab, lib: Library):
        self.lab, self.lib, self.root = lab, lib, lab.root / "benches"
        self.kernels: dict[str, dict] = {}

    def dir(self, slug: str) -> Path:
        d = self.root / slug
        if not re.fullmatch(r"[\w-]+", slug or "") or not (d / "bench.canvas").exists(): raise NotFound("There is no such bench.")
        return d

    def list(self):
        out = [{"slug": p.parent.name, "title": self.meta(p.parent)["title"], "updated": iso(__import__("datetime").datetime.fromtimestamp(p.stat().st_mtime).astimezone())} for p in self.root.glob("*/bench.canvas")]
        return sorted(out, key=lambda b: b["updated"], reverse=True)

    def meta(self, d: Path) -> dict:
        return {"title": d.name, "python": None, "trail": None, **read_json(d / "bench.json", {})}

    def _save_meta(self, d, m): write_atomic(d / "bench.json", json.dumps(m, indent=1, ensure_ascii=False))

    def create(self, title: str) -> dict:
        title = " ".join(title.split())[:120] or "Bench"; base = s = slugify(title); n = 2
        while (self.root / s).exists(): s = f"{base}-{n}"; n += 1
        d = self.root / s; (d / "cells").mkdir(parents=True); (d / "versions").mkdir()
        self._save_meta(d, {"title": title, "python": None, "trail": None}); write_atomic(d / "bench.canvas", '{"nodes":[],"edges":[]}')
        return self.get(s)

    def get(self, slug) -> dict:
        d = self.dir(slug); m = self.meta(d)
        return {"slug": slug, "title": m["title"], "python": m["python"], "canvas": read_json(d / "bench.canvas", {"nodes": [], "edges": []}),
                "cells": {p.stem: p.read_text("utf8") for p in sorted((d / "cells").glob("*.py"))}, "outputs": read_json(d / "outputs.json", {})}

    def save(self, slug, canvas: dict, cells: dict[str, str], title: str | None = None) -> dict:
        d = self.dir(slug)
        if not isinstance(canvas.get("nodes", []), list) or not isinstance(canvas.get("edges", []), list): raise ValueError("This isn't a canvas.")
        for c in cells:
            if not re.fullmatch(r"[\w-]{1,40}", c): raise ValueError("A cell has a name that can't be used.")
        new = json.dumps(canvas, indent=1, ensure_ascii=False)
        old = self.get(slug)
        if old["canvas"] != canvas or old["cells"] != cells:
            self._version(d, old)
            for p in (d / "cells").glob("*.py"):
                if p.stem not in cells: p.unlink()
            for c, s in cells.items():
                if old["cells"].get(c) != s: write_atomic(d / "cells" / f"{c}.py", s)
            write_atomic(d / "bench.canvas", new)
        if title:
            m = self.meta(d); m["title"] = " ".join(title.split())[:120]; self._save_meta(d, m)
        return self.get(slug)

    def _version(self, d, old, force=False):
        vs = sorted((d / "versions").glob("*.json"))
        if not force and vs and time.time() - vs[-1].stat().st_mtime < 120: return  # one version for two minutes of work
        write_atomic(d / "versions" / f"{now():%Y%m%d-%H%M%S-%f}.json", json.dumps({"ts": iso(), "canvas": old["canvas"], "cells": old["cells"]}, ensure_ascii=False))
        for p in vs[:-KEEP_VERSIONS]: p.unlink()

    def versions(self, slug):
        return [{"id": p.stem, "ts": read_json(p, {}).get("ts")} for p in sorted((self.dir(slug) / "versions").glob("*.json"), reverse=True)]

    def restore(self, slug, id):
        d = self.dir(slug); v = read_json(d / "versions" / f"{Path(id).name}.json", None)
        if not v: raise NotFound("That version is gone.")
        self._version(d, self.get(slug), force=True)
        for p in (d / "cells").glob("*.py"): p.unlink()
        for c, s in v["cells"].items(): write_atomic(d / "cells" / f"{c}.py", s)
        write_atomic(d / "bench.canvas", json.dumps(v["canvas"], indent=1, ensure_ascii=False))
        return self.get(slug)

    # ---- Python
    def environments(self) -> list[dict]:
        h = Path.home(); found = {}
        for base in ("miniforge3", "miniconda3", "anaconda3", "mambaforge", ".conda", ".mamba"):
            for p in [h / base / "bin/python", *(h / base / "envs").glob("*/bin/python")]:
                if p.exists(): found[str(p)] = f"{p.parent.parent.name} (conda)"
        for p in [*h.glob("*/.venv/bin/python"), *h.glob("Desktop/*/.venv/bin/python"), *h.glob("Projects/*/.venv/bin/python")]:
            found[str(p)] = f"{p.parents[2].name} (its own environment)"
        return [{"path": sys.executable, "label": "The Lab's own Python"}] + [{"path": k, "label": v} for k, v in sorted(found.items(), key=lambda x: x[1])]

    async def set_python(self, slug, path: str):
        p = Path(path).expanduser()
        if not p.is_file() or not os.access(p, os.X_OK): raise ValueError("There is no Python at this path.")
        d = self.dir(slug); m = self.meta(d); m["python"] = str(p); self._save_meta(d, m); await self.restart(slug, start=False)

    async def _kernel(self, slug) -> dict:
        k = self.kernels.get(slug)
        if k and await k["km"].is_alive(): return k
        d = self.dir(slug); py = self.meta(d)["python"] or sys.executable
        p = await asyncio.create_subprocess_exec(py, "-c", "import ipykernel", stdout=-3, stderr=-3)
        if await p.wait(): raise ValueError(f"This Python can't run cells yet. In a terminal: {py} -m pip install ipykernel")
        km = AsyncKernelManager(transport="ipc", ip=os.path.join(tempfile.mkdtemp(prefix="peira-"), "k")); km._kernel_spec = KernelSpec(argv=[py, "-m", "ipykernel_launcher", "-f", "{connection_file}"], display_name="peira", language="python")
        metrics = d / "metrics.jsonl"; metrics.touch()
        env = {**os.environ, "PEIRA_METRICS": str(metrics), "PYTHONPATH": os.pathsep.join(x for x in (str(HELPER), os.environ.get("PYTHONPATH")) if x)}
        await km.start_kernel(cwd=str(d), env=env)
        kc = km.client(); kc.start_channels(); await kc.wait_for_ready(timeout=60)
        k = self.kernels[slug] = {"km": km, "kc": kc, "lock": asyncio.Lock()}
        return k

    async def run(self, slug, cell: str, source: str, beside: dict | None = None, by: str = "you", run: str | None = None) -> dict:
        d = self.dir(slug); m = self.meta(d); run = run or new_id("r"); k = await self._kernel(slug); tell = self.lab.tell
        async with k["lock"]:
            kc = k["kc"]; t0 = time.perf_counter(); parts: list[dict] = []; error = ""; msg = kc.execute(source, store_history=True)
            tell(type="run", bench=slug, cell=cell, run=run, part="start")
            while True:
                try: r = await kc.get_iopub_msg(timeout=1)
                except Exception:
                    if not await k["km"].is_alive():
                        error = "Python stopped. It may have run out of memory. Run the cell again to start fresh."; self.kernels.pop(slug, None); break
                    continue
                if r["parent_header"].get("msg_id") != msg: continue
                c, t = r["content"], r["msg_type"]
                if t == "status" and c["execution_state"] == "idle": break
                part = None
                if t == "stream": part = {"part": "stream", "text": c["text"], "name": c["name"]}
                elif t in ("execute_result", "display_data"):
                    data = c["data"]
                    if "image/png" in data: part = {"part": "image", "data": "data:image/png;base64," + data["image/png"].replace("\n", "")}
                    elif "text/plain" in data: part = {"part": "result", "text": data["text/plain"]}
                elif t == "error":
                    error = tidy("\n".join(c["traceback"])); part = {"part": "error", "text": error, "name": c["ename"], "value": c["evalue"]}
                elif t == "clear_output": parts.clear(); part = {"part": "clear"}
                if part:
                    if part["part"] != "clear": parts.append(part)
                    tell(type="run", bench=slug, cell=cell, run=run, **part)
        secs = time.perf_counter() - t0
        text = tidy("".join(p["text"] if p["part"] == "stream" else p["text"] + "\n" for p in parts if p["part"] in ("stream", "result")))
        out = {"run": run, "ts": iso(), "seconds": round(secs, 3), "text": text, "error": error, "images": [p["data"] for p in parts if p["part"] == "image"][-6:], "source": source}
        o = read_json(d / "outputs.json", {}); o[cell] = out; write_atomic(d / "outputs.json", json.dumps(o, ensure_ascii=False))
        if not trivial(source):
            if beside and beside.get("doc") in self.lib.docs: trail = self.lab.trail_for(beside["doc"], self.lib.docs[beside["doc"]]["title"], "book")["slug"]
            else: trail = self.lab.trail_for(f"bench:{slug}", m["title"], "project")["slug"]; beside = None
            pic = None
            if out["images"]: pic = self.lab.save_capture(new_id("p"), base64.b64decode(out["images"][-1].split(",")[1]), "png")
            keep_run(self.lab, trail, f"{slug}/{cell}", source, text, error, secs, title=m["title"], beside=beside, by=by, capture=pic)
        tell(type="run", bench=slug, cell=cell, run=run, part="done", seconds=out["seconds"], error=bool(error))
        return out

    def running(self) -> list[str]:
        """Titles of the benches where code is running right now."""
        return [self.meta(self.dir(s))["title"] for s, k in list(self.kernels.items()) if k["lock"].locked()]

    async def interrupt(self, slug):
        if slug in self.kernels: await self.kernels[slug]["km"].interrupt_kernel()

    async def restart(self, slug, start=True):
        k = self.kernels.pop(slug, None)
        if k: k["kc"].stop_channels(); await k["km"].shutdown_kernel(now=True)
        if start: await self._kernel(slug)

    async def close(self):
        for s in list(self.kernels): await self.restart(s, start=False)
