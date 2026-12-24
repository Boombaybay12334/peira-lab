"""A trail becomes the start of a PEIRA article: Markdown, its pictures, and an honest list of what to check."""
from __future__ import annotations
import re, shutil
from .config import now, write_atomic
from .store import Lab, clock, when


def export(lab: Lab, slug: str) -> dict:
    t = lab.trail(slug); es = [e for e in lab.events(trail=slug) if not (e["kind"] == "read")]
    d = lab.root / "exports" / f"{slug}-{now():%Y%m%d-%H%M}"; n = 2
    while d.exists(): d = d.with_name(d.name.split("_")[0] + f"_{n}"); n += 1
    (d / "pictures").mkdir(parents=True)
    out = [f"# {t['title']}", "", "<!-- A draft made from your trail. The words in quotes belong to their sources: put them in your own words, or keep them short and credited. -->", "",
           "## Question", "", "What are you trying to find out?", "", "## Answer so far", "", "", "## Evidence", ""]
    sources: dict[str, set] = {}; checks: list[str] = []; pic = 0
    for e in es:
        s = e["source"]; where = ""
        if s["type"] == "pdf": where = f"{s['title']}, page {s['page']}"; sources.setdefault(s["title"], set()).add(s["page"])
        elif s["type"] == "video": where = f"[{s['title']}, {clock(s['second'])}]({s['url']})"; sources.setdefault(f"[{s['title']}]({s['url']})", set())
        elif s["type"] == "web": where = f"[{s['title']}]({s['url']})"; sources.setdefault(where, set())
        elif s["type"] == "photo": where = "Your own picture"
        if e["kind"] == "wrote": out += [e["text"], ""]; continue
        if e["kind"] in ("ran", "broke", "fixed"):
            if e["kind"] == "broke": continue
            c = e["code"]; out += [e["caption"] or "", "```python", c["source"][:4000], "```", ""] + (["```text", c["output"][:1200], "```", ""] if c["output"] else [])
        else:
            if e["caption"]: out += [e["caption"], ""]
            quoted = e["marks"] or ([e["selection"]] if e.get("selection") else [])
            for q in quoted: out += [f"> {q}", ""]
            out += [f"*{where}*" if not where.startswith("[") else where, ""]
            if not e["caption"] and not quoted: checks.append(f"{re.sub(r'\[(.+?)\]\(.*', r'\1', where)}: say why this matters, or leave it out")
        if e.get("capture") and lab.inside(e["capture"]).exists():
            pic += 1; src = lab.inside(e["capture"]); f = f"pictures/{pic:02d}{src.suffix}"; shutil.copy(src, d / f)
            out += [f"![{re.sub(r'[\[\]]', '', where) or 'Result'}]({f})", ""]
            if e["source"]["type"] in ("pdf", "video", "web"): checks.append(f"{f} is a picture of someone else's work: make sure you may publish it")
        if e["by"] != "you": checks.append(f"Something here was added by {e['by']}, not you")
    out += ["## Sources", ""] + [f"- {k}" + (f", pages {', '.join(map(str, sorted(v)))}" if v else "") for k, v in sources.items()] + ["", "## Not checked yet", ""] + [f"- [ ] {c}" for c in dict.fromkeys(checks)] + [""]
    md = re.sub(r"\n{3,}", "\n\n", "\n".join(out)); write_atomic(d / "draft.md", md)
    return {"path": str(d), "markdown": md}
