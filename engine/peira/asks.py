"""Things an agent would like to do. Nothing happens until the person says yes, each time."""
from __future__ import annotations
import threading, unicodedata
from .config import iso
from .store import Lab, NotFound, new_id

LONGEST = 20000


def in_plain_sight(s: str) -> str:
    """Characters that hide or reorder text are written out, so what is read is what would run."""
    return "".join(c if c in "\n\t" or unicodedata.category(c) not in ("Cc", "Cf", "Co", "Cn", "Zl", "Zp") else f"⟨U+{ord(c):04X}⟩" for c in s)


class Asks:
    def __init__(self, lab: Lab): self.lab, self.items = lab, {}

    def list(self): return [{k: v for k, v in a.items() if k != "done"} for a in self.items.values() if not a["done"].is_set()]

    def ask(self, agent: str, what: str, title: str, detail: str, wait: float = 300) -> bool:
        # Never show a part and run the whole.
        if len(detail) > LONGEST: raise ValueError(f"That is too long for a person to check. Keep it under {LONGEST} characters.")
        if len(self.items) >= 3: raise ValueError("Three questions are already waiting for the person.")
        id = new_id("a"); a = self.items[id] = {"id": id, "ts": iso(), "agent": in_plain_sight(agent)[:60], "what": what, "title": in_plain_sight(title)[:200], "detail": in_plain_sight(detail), "lines": detail.count("\n") + 1, "done": threading.Event(), "allow": False}
        self.lab.tell(type="ask", id=id); a["done"].wait(wait); a["done"].set(); self.items.pop(id, None); self.lab.tell(type="ask", id=id, closed=True)
        return a["allow"]

    def answer(self, id: str, allow: bool):
        a = self.items.get(id)
        if not a or a["done"].is_set(): raise NotFound("This question has already closed.")
        a["allow"] = allow is True; a["done"].set()
