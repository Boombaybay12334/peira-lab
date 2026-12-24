"""Reads the numbers your training loop sent with peira_track."""
import json
from pathlib import Path


def data(params):
    bench = "".join(c for c in str(params.get("bench") or "") if c.isalnum() or c in "-_")
    files = [Path("benches") / bench / "metrics.jsonl"] if bench else [Path(".lab/metrics.jsonl"), *Path("benches").glob("*/metrics.jsonl")]
    files = [f for f in files if f.exists() and f.stat().st_size]
    if not files:
        return {"rows": [], "layers": []}
    rows = []
    for line in max(files, key=lambda f: f.stat().st_mtime).read_text().splitlines():
        try:
            r = json.loads(line)
        except ValueError:
            continue
        if rows and isinstance(r.get("step"), (int, float)) and isinstance(rows[-1].get("step"), (int, float)) and r["step"] < rows[-1]["step"]:
            rows = []  # the step went back to the start: a new run
        rows.append(r)
    layers = list(dict.fromkeys(k for r in rows[-1:] for k in (r.get("grad") or {})))[:60]
    every = max(1, len(rows) // 600)
    return {"rows": rows[::every] + (rows[-1:] if (len(rows) - 1) % every else []), "layers": layers}
