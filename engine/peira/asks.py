"""Things an agent would like to do. Nothing happens until the person says yes, each time."""
from __future__ import annotations
import threading, time
from .config import iso
from .store import Lab, NotFound, new_id


class Asks:
    def __init__(self, lab: Lab): self.lab, self.items = lab, {}

    def list(self): return [{k: v for k, v in a.items() if k != "done"} for a in self.items.values() if not a["done"].is_set()]

    def ask(self, agent: str, what: str, title: str, detail: str, wait: float = 300) -> bool:
        id = new_id("a"); a = self.items[id] = {"id": id, "ts": iso(), "agent": agent[:60], "what": what, "title": title[:200], "detail": detail[:20000], "done": threading.Event(), "allow": False}
        self.lab.tell(type="ask", id=id); a["done"].wait(wait); a["done"].set(); self.items.pop(id, None); self.lab.tell(type="ask", id=id, closed=True)
        return a["allow"]

    def answer(self, id: str, allow: bool):
        a = self.items.get(id)
        if not a or a["done"].is_set(): raise NotFound("This question has already closed.")
        a["allow"] = allow is True; a["done"].set()
