"""Captions a person uploads: .srt, .vtt, or a plain transcript with or without times."""
from __future__ import annotations
import html, re

TIME = r"(?:(\d{1,2}):)?(\d{1,2}):(\d{2})(?:[.,](\d{1,3}))?"
ARROW = re.compile(TIME + r"\s*-->\s*" + TIME)
LEAD = re.compile(r"^\W{0,2}" + TIME + r"\W{0,3}\s*(.*)$")


def secs(h, m, s, ms) -> float:
    return int(h or 0) * 3600 + int(m) * 60 + int(s) + int((ms or "0").ljust(3, "0")) / 1000


def parse(raw: bytes) -> list[dict]:
    """→ [{start, end, text}], start None when the file has no times."""
    if len(raw) > 5_000_000: raise ValueError("This file is too big to be captions.")
    for enc in ("utf-8-sig", "utf-16", "cp1252"):
        try:
            t = raw.decode(enc); break
        except UnicodeError:
            continue
    else:
        raise ValueError("This file isn't readable text.")
    t = t.replace("\r\n", "\n").replace("\r", "\n"); cues: list[dict] = []
    if "-->" in t:
        for block in re.split(r"\n\s*\n", t):
            m = ARROW.search(block)
            if not m: continue
            g = m.groups(); body = block[m.end():].split("\n", 1)
            text = tidy(body[1] if len(body) > 1 else "")
            if text and not (cues and text == cues[-1]["text"]):
                cues.append({"start": secs(*g[:4]), "end": secs(*g[4:]), "text": text})
        return cues
    lines = [l.strip() for l in t.split("\n") if l.strip()]
    timed = [LEAD.match(l) for l in lines]
    if sum(bool(m) for m in timed) >= max(2, len(lines) // 4):
        for l, m in zip(lines, timed):
            if m: cues.append({"start": secs(*m.groups()[:4]), "end": None, "text": tidy(m[5])})
            elif cues: cues[-1]["text"] = (cues[-1]["text"] + " " + tidy(l)).strip()
        for a, b in zip(cues, cues[1:]): a["end"] = b["start"]
        if cues: cues[-1]["end"] = cues[-1]["start"] + 30
        return [c for c in cues if c["text"]]
    return [{"start": None, "end": None, "text": tidy(p)} for p in re.split(r"\n\s*\n", t) if p.strip()]


def tidy(s: str) -> str:
    return " ".join(html.unescape(re.sub(r"<[^<>]+>|\{\\[^{}]+\}", "", s)).split())


def around(cues: list[dict], second: float, before: float = 25, after: float = 15) -> str:
    return " ".join(c["text"] for c in cues if c["start"] is not None and c["end"] >= second - before and c["start"] <= second + after)
