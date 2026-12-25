#!/usr/bin/env bash
# Installs, updates, breaks and undoes the Lab the way a person would, in a home folder of its own.
# The interface must be built first. Run: bash engine/tests/updates.sh
set -euo pipefail
root=$(cd "$(dirname "$0")/../.." && pwd); w=$(mktemp -d); real=$HOME
export UV_CACHE_DIR="${UV_CACHE_DIR:-$real/.cache/uv}" UV_PYTHON_INSTALL_DIR="${UV_PYTHON_INSTALL_DIR:-$real/.local/share/uv/python}" HOME="$w/home" PEIRA_PORT=4794; unset PEIRA_HOME XDG_DATA_HOME || true; mkdir -p "$HOME"
# Stand-ins, so that this never touches the real Lab service of whoever runs it, or opens their browser.
mkdir "$w/bin"; for x in systemctl xdg-open; do printf '#!/bin/sh\nexit 1\n' > "$w/bin/$x"; chmod +x "$w/bin/$x"; done; export PATH="$w/bin:$PATH" BROWSER="$w/bin/xdg-open"
peira="$HOME/.local/bin/peira"; trap '"$peira" stop >/dev/null 2>&1 || true; rm -rf "$w"' EXIT
build() { # version, and what to add to server.py
  rm -rf "$w/src"; mkdir "$w/src"; (cd "$root/engine" && tar -c --exclude=.venv --exclude=dist --exclude=tests .) | tar -x -C "$w/src"
  sed -i "s/^version = .*/version = \"$1\"/" "$w/src/pyproject.toml"; sed -i "s/__version__ = .*/__version__ = \"$1\"/" "$w/src/peira/__init__.py"; printf '%s\n' "${2:-}" >> "$w/src/peira/server.py"
  (cd "$w/src" && uv build --wheel -o "$w" >/dev/null 2>&1); }
api() { curl -fsS --noproxy '*' -H "Content-Type: application/json" -H "X-Peira-Token: $(cat "$HOME/PeiraLab/.lab/token")" "$@"; }
install() { bash "$root/install.sh" "$w/peira_lab-$1-py3-none-any.whl" "$root/engine/tested-versions.txt" </dev/null >"$w/out.txt" 2>&1; }
is() { got=$(api http://127.0.0.1:4794/api/state | python3 -c 'import json,sys; d=json.load(sys.stdin); print(d["version"], d["trails"])'); [ "$got" = "$1" ] || { cat "$w/out.txt"; echo "FAIL: expected $1, got $got"; exit 1; }; }
copies() { [ "$(ls "$HOME/PeiraLab-backups" | grep -c update)" = "$1" ] || { echo "FAIL: expected $1 copies"; ls "$HOME/PeiraLab-backups"; exit 1; }; }

build 0.0.1; build 0.0.2; build 0.0.3 'raise RuntimeError("cannot even be read")'
build 0.0.4 'def serve(*a, **k): raise RuntimeError("will not start")'
install 0.0.1; is "0.0.1 0"; api -X POST -d '{"title":"Precious"}' http://127.0.0.1:4794/api/trails >/dev/null; echo "ok  installs"
install 0.0.2; is "0.0.2 1"; copies 1; echo "ok  updates, with a copy made first"
if install 0.0.3; then echo "FAIL: a broken version was accepted"; exit 1; fi; is "0.0.2 1"; copies 2; echo "ok  a version that can't be read is taken out again"
if install 0.0.4; then echo "FAIL: a broken version was accepted"; exit 1; fi; is "0.0.2 1"; copies 3; echo "ok  a version that won't start is taken out again"
bash "$HOME/.local/share/peira-lab/install.sh" --undo </dev/null >"$w/out.txt" 2>&1; is "0.0.1 1"; echo "ok  an update can be undone, and nothing kept is lost"
