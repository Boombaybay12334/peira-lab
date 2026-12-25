"""The `peira` command."""
from __future__ import annotations
import argparse, json, os, shutil, subprocess, sys, tarfile, time, urllib.error, urllib.request, webbrowser
from pathlib import Path
from . import __version__
from .config import home, token
from .server import PORT


def port() -> int: return int(os.environ.get("PEIRA_PORT") or PORT)


def call(method: str, path: str, body=None, timeout=60):
    r = urllib.request.Request(f"http://127.0.0.1:{port()}{path}", method=method, data=None if body is None else json.dumps(body).encode(), headers={"X-Peira-Token": token(home()), "Content-Type": "application/json"})
    try:
        with urllib.request.build_opener(urllib.request.ProxyHandler({})).open(r, timeout=timeout) as f: return json.loads(f.read() or b"null")
    except urllib.error.HTTPError as e:
        try: d = json.loads(e.read())["detail"]
        except Exception: d = str(e)
        raise SystemExit(d if isinstance(d, str) else "The Lab couldn't do that.")


def alive() -> bool:
    try: call("GET", "/api/state", timeout=3); return True
    except (OSError, SystemExit): return False


UNIT = """[Unit]
Description=Peira Lab
[Service]
UMask=0077
NoNewPrivileges=yes
ExecStart={exe} start --quiet
Restart=on-failure
RestartSec=3
Environment=PATH={path}
[Install]
WantedBy=default.target
"""


def start(a):
    if alive():
        if not a.quiet: print("The Lab is already running."); open_(a)
        return
    from .server import serve
    if not a.quiet: print(f"The Lab is running. Open it with: peira open   (stop with Ctrl+C)")
    serve(port=port())


def open_(a):
    if not alive(): raise SystemExit("The Lab isn't running. Start it with: peira start")
    url = call("POST", "/api/window")["url"]  # works once, for a minute
    for b in ("chromium", "google-chrome-stable", "google-chrome", "brave", "vivaldi-stable", "microsoft-edge-stable"):
        if shutil.which(b): subprocess.Popen([b, f"--app={url}"], stdout=-3, stderr=-3, start_new_session=True); return
    if not webbrowser.open(url): print(url)


def stop(a):
    if not alive(): print("The Lab isn't running."); return
    call("POST", "/api/stop")
    for _ in range(60):
        if not alive(): print("The Lab has stopped."); return
        time.sleep(0.25)
    raise SystemExit("The Lab is still running.")


NO, NOT_STARTED = 3, 4  # what install.sh listens for


def before_update(a):
    """Called by install.sh: nothing of the person's may be lost to an update."""
    from .server import backup as b; from .store import Lab
    if not home().exists(): return
    busy = call("GET", "/api/state").get("running") or [] if alive() else []
    if busy:
        print(f"Code is still running on: {', '.join(busy)}. Updating stops it.")
        if not sys.stdin.isatty() or not input("Go on? (y/N) ").strip().lower().startswith("y"): raise SystemExit(NO)
    print("A copy of your Lab from before the update:", call("POST", "/api/backup", {"why": "update"}, 600)["path"] if alive() else b(Lab(), "update"))


def setup(a):
    print("Peira Lab setup. Nothing here is final: everything can be changed later in the Lab.\n"); home().mkdir(parents=True, exist_ok=True)
    u = Path.home() / ".config/systemd/user/peira-lab.service"
    ok = alive()
    if shutil.which("systemctl"):
        exe = shutil.which("peira") or f"{sys.executable} -m peira.cli"; u.parent.mkdir(parents=True, exist_ok=True); u.write_text(UNIT.format(exe=exe, path=os.environ.get("PATH", "")))
        if alive() and subprocess.run(["systemctl", "--user", "is-active", "--quiet", "peira-lab"], capture_output=True).returncode: stop(a)  # one started by hand would keep the port
        ok = all(subprocess.run(["systemctl", "--user", *c], capture_output=True).returncode == 0 for c in (["daemon-reload"], ["enable", "peira-lab"], ["restart", "peira-lab"]))
        print("The Lab now starts by itself with your laptop." if ok else "I couldn't make the Lab start by itself with your laptop. After a restart, use: peira start")
    if not ok:
        if alive(): stop(a)  # it may be the version from before
        subprocess.Popen([sys.executable, "-m", "peira.cli", "start", "--quiet"], stdin=-3, stdout=-3, stderr=-3, start_new_session=True)
    for _ in range(60):
        if alive(): break
        time.sleep(0.5)
    else: print("The Lab didn't start. See: journalctl --user -u peira-lab, or run: peira start"); raise SystemExit(NOT_STARTED)
    known = bool(call("GET", "/api/state")["library"])
    if known: print("Your books, trails and settings are as they were.")
    elif sys.stdin.isatty():
        p = input("\nWhere are your books? (a folder or a PDF, Enter to skip) ").strip()
        if p: r = call("POST", "/api/library", {"path": p}, 600); print(f"{len(r['added'])} added" + (f", {len(r['skipped'])} skipped" if r["skipped"] else "") + ". They're being read in now.")
        if input("Download the small search model, about 70 MB, so you can search by meaning? (y/N) ").strip().lower().startswith("y"):
            call("POST", "/api/meaning/download", {}, 900); print("Done.")
    print("\nOpening the Lab.\n" if known else "\nConnect the tab and the browser extension from Settings in the Lab. Opening it now.\n"); doctor(a, quiet=True); open_(a)


def doctor(a, quiet=False):
    import importlib.util as iu
    t = shutil.which("tesseract"); rows = [(bool(t), "Reading pictures (Tesseract)", "sudo pacman -S tesseract tesseract-data-eng")]
    if t: rows.append(("eng" in subprocess.run([t, "--list-langs"], capture_output=True, text=True).stdout, "English for Tesseract", "sudo pacman -S tesseract-data-eng"))
    rows += [(shutil.disk_usage(home() if home().exists() else Path.home()).free > 2e9, "2 GB of free disk space", "Free some space"), (alive(), "The Lab is running", "peira start")]
    rows.append((iu.find_spec("fastembed") is not None, "Search by meaning (optional)", "uv tool install 'peira-lab[all]'"))
    if shutil.which("ufw"): rows.append((False, "A firewall (ufw) is installed. If the tab can't find the laptop, let your home network in", "sudo ufw allow from 192.168.0.0/16 to any port 4778 proto tcp"))
    for ok, what, fix in rows:
        if not ok or not quiet: print(("  ok   " if ok else "  ->   ") + what + ("" if ok else f": {fix}"))


def run(a):
    if not a.command: raise SystemExit("Say what to run, for example: peira run train.py")
    cmd = a.command; script = next((Path(c) for c in cmd if c.endswith(".py") and Path(c).is_file()), None)
    if script and Path(cmd[0]) == script: cmd = [shutil.which("python") or shutil.which("python3") or sys.executable, "-u", *cmd]
    cwd = Path.cwd(); metrics = home() / ".lab/metrics.jsonl"; metrics.parent.mkdir(parents=True, exist_ok=True); metrics.write_text("")
    env = {**os.environ, "PEIRA_METRICS": str(metrics), "PYTHONUNBUFFERED": "1", "PYTHONPATH": os.pathsep.join(x for x in (str(Path(__file__).parent / "helper"), os.environ.get("PYTHONPATH")) if x)}
    import threading
    t0 = time.time(); out, err = bytearray(), bytearray(); p = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, env=env)
    def pipe(src, dst, keep):
        while b := src.read1(4096):
            dst.buffer.write(b); dst.flush(); keep += b
            if len(keep) > 400_000: del keep[100_000:200_000]
    ts = [threading.Thread(target=pipe, args=x) for x in ((p.stdout, sys.stdout, out), (p.stderr, sys.stderr, err))]
    [t.start() for t in ts]
    while True:
        try: rc = p.wait(); break
        except KeyboardInterrupt: continue  # the program got the same Ctrl+C: let it finish its own way
    [t.join() for t in ts]
    git = subprocess.run(["git", "rev-parse", "--short", "HEAD"], capture_output=True, text=True, cwd=cwd); e = err.decode(errors="replace")
    failed = rc not in (0, 130, -2)
    body = {"key": str((script or Path(cmd[0])).resolve() if script else " ".join(a.command)), "title": script.name if script else a.command[0], "source": script.read_text("utf8", "replace")[:200_000] if script else " ".join(a.command),
            "output": out.decode(errors="replace") + ("" if failed else e[-4000:]), "error": (e[-12000:] or f"It stopped with code {rc}.") if failed else "", "seconds": time.time() - t0, "project": cwd.name, "project_path": str(cwd), "beside": not a.alone,
            "where": {"folder": str(cwd), "command": " ".join(a.command), "commit": git.stdout.strip() or None}}
    try: r = call("POST", "/api/code", body); print(f"\nKept in the Lab ({r['kind']}).", file=sys.stderr)
    except (OSError, SystemExit):
        q = home() / ".lab/waiting"; q.mkdir(parents=True, exist_ok=True); (q / f"{time.time_ns()}.json").write_text(json.dumps(body)); print("\nThe Lab isn't running. This run is saved and will be added when it starts.", file=sys.stderr)
    raise SystemExit(rc if rc >= 0 else 128 - rc)


def new(a):
    from .instruments import Instruments; from .store import Lab
    print("Made. Edit it here, the Lab shows changes as you save:\n  " + (call("POST", "/api/instruments", {"name": a.name}) if alive() else Instruments(Lab()).create(a.name))["path"])


def restore(a):
    f = Path(a.file).expanduser()
    if alive(): raise SystemExit("Stop the Lab first: peira stop")
    h = home(); keep = None
    with tarfile.open(f) as t:
        tops = {m.name.split("/")[0] for m in t.getmembers()}
        if len(tops) != 1: raise SystemExit("This isn't a Peira Lab backup.")
        tmp = h.parent / f".peira-restore-{int(time.time())}"; t.extractall(tmp, filter="data")
    if h.exists(): keep = h.with_name(f"{h.name}-before-restore-{int(time.time())}"); h.rename(keep)
    (tmp / tops.pop()).rename(h); tmp.rmdir(); print(f"Restored to {h}." + (f" What was there before is in {keep}." if keep else ""))


def backup(a):
    from .server import backup as b; from .store import Lab
    print(call("POST", "/api/backup", {}, 600)["path"] if alive() else b(Lab()))


def rebuild(a):
    from .store import Lab
    if alive(): raise SystemExit("Stop the Lab first: peira stop")
    l = Lab(); l.rebuild(); print("The index is rebuilt from your files.")


def mcp(a):
    from .agent import main as m; m()


def main(argv=None):
    p = argparse.ArgumentParser(prog="peira", description="Peira Lab: read, watch and code without stopping to save anything."); p.add_argument("--version", action="version", version=__version__); s = p.add_subparsers(dest="cmd", required=True)
    def add(n, f, h, **k): q = s.add_parser(n, help=h, **k); q.set_defaults(f=f); return q
    add("setup", setup, "first-time setup"); add("start", start, "start the Lab").add_argument("--quiet", action="store_true"); add("stop", stop, "stop the Lab"); add("before-update", before_update, "used by install.sh"); add("open", open_, "open the Lab's window"); add("doctor", doctor, "check that everything needed is there")
    q = add("run", run, "run a script and keep what happened"); q.add_argument("--alone", action="store_true", help="don't tie it to the page being read"); q.add_argument("command", nargs=argparse.REMAINDER)
    q = add("new", new, "make an instrument"); q.add_argument("what", choices=["instrument"]); q.add_argument("name")
    add("backup", backup, "save a copy of everything"); add("restore", restore, "bring a backup back").add_argument("file"); add("rebuild", rebuild, "rebuild the search index"); add("agent", mcp, "the agent door (used by agents, not by you)")
    a = p.parse_args(argv); a.f(a)


if __name__ == "__main__": main()
