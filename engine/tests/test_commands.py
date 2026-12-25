"""The command line and the agent door, used from outside, against a running Lab."""
import asyncio, json, os, subprocess, sys, time
import pytest


@pytest.fixture
def lab(tmp_path, books):
    env = {**os.environ, "PEIRA_HOME": str(tmp_path / "Lab"), "PEIRA_PORT": "4796"}
    def peira(*a, **k): return subprocess.run([sys.executable, "-m", "peira.cli", *a], env=env, capture_output=True, text=True, timeout=90, **k)
    p = subprocess.Popen([sys.executable, "-m", "peira.cli", "start", "--quiet"], env=env)
    from peira import cli
    old = {k: os.environ.get(k) for k in ("PEIRA_HOME", "PEIRA_PORT")}; os.environ.update(PEIRA_HOME=env["PEIRA_HOME"], PEIRA_PORT="4796")
    for _ in range(100):
        if cli.alive(): break
        time.sleep(.1)
    peira.env, peira.proc, peira.call = env, p, cli.call; yield peira
    p.terminate(); p.wait(15)
    for k, v in old.items(): os.environ.pop(k, None) if v is None else os.environ.update({k: v})


def test_run_keeps_broke_and_fixed_even_while_off(lab, tmp_path):
    w = tmp_path / "work"; w.mkdir(); f = w / "train.py"
    f.write_text("print('hi')\nraise ValueError('shapes differ')"); r = lab("run", "train.py", cwd=w); assert r.returncode == 1 and "hi" in r.stdout and "shapes differ" in r.stderr and "Kept in the Lab (broke)" in r.stderr
    lab.proc.terminate(); assert lab.proc.wait(15) is not None
    f.write_text("print('better')"); r = lab("run", "train.py", cwd=w); assert r.returncode == 0 and "will be added" in r.stderr
    p = subprocess.Popen([sys.executable, "-m", "peira.cli", "start", "--quiet"], env=lab.env)
    try:
        for _ in range(100):
            try: s = lab.call("GET", "/api/trails/work"); break
            except (SystemExit, OSError): time.sleep(.1)
        assert [e["kind"] for x in reversed(s["sessions"]) for e in x["events"]] == ["broke", "fixed"]
    finally: p.terminate(); p.wait(15)


def test_backup_and_restore(lab, tmp_path):
    lab.call("POST", "/api/trails", {"title": "Precious"}); f = lab("backup").stdout.strip(); assert f.endswith(".tar.gz")
    lab.call("DELETE", "/api/trails/precious"); assert "Stop the Lab first" in lab("restore", f).stderr
    lab.proc.terminate(); lab.proc.wait(15); r = lab("restore", f); assert r.returncode == 0, r.stderr
    assert (tmp_path / "Lab/trails/precious/trail.json").exists() and list(tmp_path.glob("Lab-before-restore-*"))


def test_before_an_update(lab, tmp_path):
    lab.call("POST", "/api/trails", {"title": "Precious"}); r = lab("before-update"); assert r.returncode == 0 and "-update.tar.gz" in r.stdout and len(list(tmp_path.glob("Lab-backups/*-update.tar.gz"))) == 1
    s = lab.call("POST", "/api/benches", {"title": "Long training"})["slug"]; lab.call("POST", f"/api/benches/{s}/run", {"cell": "c1", "source": "import time; time.sleep(60)"})
    for _ in range(150):
        if lab.call("GET", "/api/state")["running"]: break
        time.sleep(.1)
    r = lab("before-update"); assert r.returncode == 3 and "Long training" in r.stdout and len(list(tmp_path.glob("Lab-backups/*-update.tar.gz"))) == 1
    assert "stopped" in lab("stop").stdout and lab.proc.wait(15) in (0, -15)
    for k in range(7): time.sleep(1.01); assert lab("before-update").returncode == 0  # also while the Lab is off
    assert len(list(tmp_path.glob("Lab-backups/*-update.tar.gz"))) == 5


def test_an_agent_can_look_only_when_let_in(lab):
    pytest.importorskip("mcp")
    from mcp import ClientSession, StdioServerParameters
    from mcp.client.stdio import stdio_client
    lab.call("POST", "/api/trails", {"title": "Seen"}); lab.call("POST", "/api/notes", {"trail": "seen", "text": "marmalade theory"})
    bad = lambda r: getattr(r, "is_error", None) or getattr(r, "isError", False)
    async def go():
        async with stdio_client(StdioServerParameters(command=sys.executable, args=["-m", "peira.cli", "agent"], env=lab.env)) as (r, w):
            async with ClientSession(r, w) as s:
                await s.initialize(); names = {t.name for t in (await s.list_tools()).tools}
                assert names == {"search", "trails", "read_trail", "page_text", "benches", "run_code", "add_to_bench"}
                shut = await s.call_tool("search", {"query": "marmalade"}); assert bad(shut) and "closed" in shut.content[0].text
                lab.call("PUT", "/api/settings", {"agent": True}); ok = await s.call_tool("search", {"query": "marmalade"}); assert not bad(ok) and "marmalade theory" in ok.content[0].text
    asyncio.run(go())
