"""Check-ins: off unless switched on. A few kept things come back after a while. No scores, no streaks."""
from __future__ import annotations
import json
from datetime import timedelta
from .config import iso, now, read_json, write_atomic
from .store import Lab, when

STEPS = [2, 6, 15, 40, 100, 250]


class Review:
    def __init__(self, lab: Lab): self.lab, self.file = lab, lab.root / ".lab/review.json"

    def due(self) -> list[dict]:
        if not self.lab.settings["check_ins"]: return []
        st = read_json(self.file, {}); out = []; today = f"{now():%Y-%m-%d}"
        left = 3 - sum(v.get("on", "")[:10] == today for v in st.values())
        for e in self.lab.events(kinds=("kept", "watched", "fixed")):
            if len(out) >= left: break
            if e["by"] != "you": continue
            s = st.get(e["id"]); day = when(s["next"]) if s else when(e["ts"]) + timedelta(days=STEPS[0])
            if day <= now():
                src = e["source"]
                what = f"“{e['marks'][0][:160]}”" if e["marks"] else e["caption"][:160] if e["caption"] else f"page {src['page']} of {src['title']}" if src.get("page") else src.get("title", "this")
                out.append({"event": e, "prompt": f"Can you still say what broke here, and why the fix works? ({src.get('title')})" if e["kind"] == "fixed" else f"Can you still explain this? {what}"})
        return out

    def answer(self, id: str, a: str):
        self.lab.event(id); st = read_json(self.file, {}); s = st.get(id, {"step": 0})
        step = min(s["step"] + 1, len(STEPS) - 1) if a == "yes" else 0 if a == "not_yet" else s["step"]
        days = STEPS[step] if a != "later" else 1
        st[id] = {"step": step, "next": iso(now() + timedelta(days=days)), "on": iso()}; write_atomic(self.file, json.dumps(st))
