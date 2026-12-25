"""Small tools the person builds. One JavaScript file (the open anywidget format), and a Python file if it needs data."""
from __future__ import annotations
import json, re, subprocess, sys, threading
from pathlib import Path
from .config import read_json, write_atomic
from .store import Lab, NotFound, slugify

BUILTIN = Path(__file__).parent / "instruments"
STARTER_JS = '''// Your instrument. Save this file and the bench shows the change at once, with everything you had set still set.
// The format is anywidget's, so this also works in Jupyter and marimo: https://anywidget.dev/en/afm/
export default {
  render({ model, el }) {
    // What data.py gave. Delete data.py and these lines if your instrument needs no data.
    const dots = model.get("data") ?? [];
    const line = document.createElement("p");
    line.textContent = `data.py gave ${dots.length} points. The last one is ${JSON.stringify(dots.at(-1))}.`;

    // Something to press. What you set and save here is kept with the bench.
    const button = document.createElement("button");
    const show = () => { button.textContent = `Pressed ${model.get("count") ?? 0} times`; };
    button.onclick = () => { model.set("count", (model.get("count") ?? 0) + 1); model.save_changes(); };
    model.on("change:count", show);
    show();

    el.append(line, button);
    // In a PEIRA article nothing can be edited: leave out what only makes sense on the bench.
    if (model.get("published")) button.remove();
  },

  // Optional: fills in the source line and the "guessed" line when you make a PEIRA scene.
  // credits: (state) => ({ sources: ["Where this comes from"], guessed: ["What nobody knows for sure"] }),
};
'''
STARTER_PY = '''"""Optional: gives your instrument its data. Delete this file if you don't need it.

data() is called when the instrument opens, and index.js finds the answer in model.get("data").
To ask again with other settings:  model.send({ n: 5 })
and to hear the answer:            model.on("msg:custom", (answer) => console.log(answer))
"""


def data(params):
    n = int(params.get("n", 10))
    return [{"x": i, "y": i * i} for i in range(n)]
'''


class Instruments:
    def __init__(self, lab: Lab): self.lab, self.root = lab, lab.root / "instruments"; self._stop = threading.Event(); self._thread = None

    # ---- a saved file shows on the bench by itself
    def _look(self) -> dict[str, tuple]:
        out = {}
        for d in self.root.glob("*/"):
            try: out[d.name] = tuple(sorted((p.name, s.st_mtime_ns, s.st_size) for p in d.iterdir() if p.is_file() and not p.name.startswith(".") for s in [p.stat()]))
            except OSError: pass  # an editor is swapping files; the next look sees the result
        return out

    def watch(self, every: float = 0.6):
        def go():
            seen = self._look()
            while not self._stop.wait(every):
                if not self.lab.listeners: continue  # no window open, nobody to show it to
                new = self._look()
                for n in new.keys() | seen.keys():
                    if new.get(n) != seen.get(n): self.lab.tell(type="instrument", name=n)
                seen = new
        self._thread = threading.Thread(target=go, name="instruments", daemon=True); self._thread.start()

    def stop(self): self._stop.set()

    def dir(self, name: str) -> Path:
        if re.fullmatch(r"[\w-]+", name or ""):
            for b in (self.root, BUILTIN):  # the person's own version of a built-in one wins
                if (b / name / "index.js").exists(): return b / name
        raise NotFound("There is no such instrument.")

    def list(self):
        names = {p.parent.name for b in (BUILTIN, self.root) for p in b.glob("*/index.js")}; out = []
        for n in sorted(names):
            d = self.dir(n); m = read_json(d / "instrument.json", {}) if d.is_relative_to(self.root) else json.loads((d / "instrument.json").read_text())
            out.append({"name": n, "title": m.get("title", n), "about": m.get("about", ""), "builtin": d.is_relative_to(BUILTIN), "data": (d / "data.py").exists(),
                        "changed": max(p.stat().st_mtime for p in d.glob("*") if p.is_file())})
        return out

    def create(self, name: str) -> dict:
        slug = slugify(name); d = self.root / slug
        if d.exists(): raise ValueError("You already have an instrument with this name.")
        write_atomic(d / "index.js", STARTER_JS); write_atomic(d / "data.py", STARTER_PY)
        write_atomic(d / "instrument.json", json.dumps({"title": name.strip()[:80], "about": ""}, indent=1, ensure_ascii=False))
        return {**next(i for i in self.list() if i["name"] == slug), "path": str(d)}

    def file(self, name: str, file: str) -> Path:
        d = self.dir(name).resolve(); p = (d / file).resolve()
        if not p.is_relative_to(d) or not p.is_file(): raise NotFound("That file isn't there.")
        return p

    def data(self, name: str, params: dict) -> object:
        """Runs the instrument's own Python in a separate process, so a mistake there can't take the Lab down."""
        f = self.dir(name) / "data.py"
        if not f.exists(): raise NotFound("This instrument has no data.py.")
        run = "import sys,json,importlib.util as u;s=u.spec_from_file_location('data',sys.argv[1]);m=u.module_from_spec(s);s.loader.exec_module(m);r=m.data(json.load(sys.stdin));sys.stdout.write('\\x1e'+json.dumps(r))"
        try: r = subprocess.run([sys.executable, "-c", run, str(f)], input=json.dumps(params), capture_output=True, text=True, timeout=30, cwd=self.lab.root)
        except subprocess.TimeoutExpired: raise ValueError("data.py took longer than 30 seconds, so it was stopped.")
        if r.returncode: raise ValueError(r.stderr.strip().splitlines()[-1] if r.stderr.strip() else "data.py stopped.")
        return json.loads(r.stdout.rsplit("\x1e", 1)[1])
