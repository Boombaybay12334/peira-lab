"""Where things live, and the few settings there are."""
from __future__ import annotations
import json, os, secrets, tempfile
from datetime import datetime
from pathlib import Path

DEFAULTS = {
    "screenshots_dir": "",
    "reading_apps": ["Samsung Notes", "Notes", "Chrome", "Samsung Internet", "Internet", "YouTube", "Coursera",
                     "Udemy", "Kindle", "Readest", "Moon+ Reader", "Adobe Acrobat", "Drive"],
    "send_all_apps": False, "check_ins": False, "meaning_search": True, "theme": "dusk",
    "screenshot_cutoff": 0.4, "sites": [], "agent": False, "ocr_language": "eng",
}


def home() -> Path:
    return Path(os.environ.get("PEIRA_HOME") or Path.home() / "PeiraLab").expanduser()


def now() -> datetime:
    return datetime.now().astimezone()


def iso(t: datetime | None = None) -> str:
    return (t or now()).isoformat(timespec="seconds")


def write_atomic(path: Path, data: str | bytes) -> None:
    """Write next to the file, flush to disk, then swap it in: a crash leaves the old or the new file, never half."""
    path.parent.mkdir(parents=True, exist_ok=True)
    raw = data.encode() if isinstance(data, str) else data
    fd, tmp = tempfile.mkstemp(dir=path.parent, prefix=".tmp-")
    try:
        with os.fdopen(fd, "wb") as f:
            f.write(raw); f.flush(); os.fsync(f.fileno())
        os.replace(tmp, path)
    except BaseException:
        if os.path.exists(tmp):
            os.unlink(tmp)
        raise


def read_json(path: Path, default):
    try:
        return json.loads(path.read_text("utf8"))
    except FileNotFoundError:
        return default
    except ValueError:
        # Keep the damaged copy where a person can look at it instead of writing over it.
        path.replace(path.with_suffix(path.suffix + f".damaged-{int(now().timestamp())}"))
        return default


class Settings:
    def __init__(self, root: Path):
        self.path = root / "config.json"
        self.data = {**DEFAULTS, **read_json(self.path, {})}

    def __getitem__(self, k):
        return self.data[k]

    def update(self, new: dict) -> dict:
        for k, v in new.items():
            if k not in DEFAULTS:
                continue
            want = type(DEFAULTS[k])
            if want is float and isinstance(v, (int, float)) and not isinstance(v, bool):
                v = min(0.95, max(0.2, float(v)))
            elif not isinstance(v, want):
                raise ValueError(f"{k} has the wrong kind of value")
            self.data[k] = v
        write_atomic(self.path, json.dumps(self.data, indent=2, ensure_ascii=False))
        return self.data


def token(root: Path) -> str:
    p = root / ".lab" / "token"
    if not p.exists():
        write_atomic(p, secrets.token_urlsafe(32))
        p.chmod(0o600)
    return p.read_text().strip()
