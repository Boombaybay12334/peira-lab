#!/usr/bin/env bash
# Installs Peira Lab on this laptop, for this user only. Run it again to update.
# An update first makes a copy of ~/PeiraLab, and the version before it is kept.
#   bash install.sh                                        the newest release
#   bash install.sh peira_lab-0.9.0-py3-none-any.whl       a file you already have
#   bash ~/.local/share/peira-lab/install.sh --undo        back to the version before
set -euo pipefail
repo=Boombaybay12334/peira-lab
lab="${PEIRA_HOME:-$HOME/PeiraLab}"
keep="${XDG_DATA_HOME:-$HOME/.local/share}/peira-lab"

if ! command -v tesseract >/dev/null || ! tesseract --list-langs 2>/dev/null | grep -qx eng; then
  if command -v pacman >/dev/null; then echo "Peira Lab needs Tesseract to read your screenshots. This asks for your password."; sudo pacman -S --needed tesseract tesseract-data-eng
  elif command -v apt-get >/dev/null; then sudo apt-get install -y tesseract-ocr tesseract-ocr-eng
  elif command -v dnf >/dev/null; then sudo dnf install -y tesseract tesseract-langpack-eng
  else echo "Please install Tesseract with English first."; exit 1; fi
fi
if ! command -v uv >/dev/null; then
  if command -v pacman >/dev/null; then sudo pacman -S --needed uv; else echo "Please install uv first: https://docs.astral.sh/uv/"; exit 1; fi
fi
export PATH="$(uv tool dir --bin):$PATH"
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
mkdir -p "$keep/versions"; chmod 700 "$keep"

# 1. Get the version to install. Nothing on the laptop has changed yet.
undo=""
if [ "${1:-}" = "--undo" ]; then
  undo=yes
  [ -e "$keep/previous" ] || { echo "There is no earlier version to go back to."; exit 1; }
  cp "$keep"/previous/* "$tmp/"
elif [ $# -gt 0 ]; then
  cp "$1" "$tmp/"; cp "${2:-$(dirname "$0")/engine/tested-versions.txt}" "$tmp/tested-versions.txt" 2>/dev/null || : > "$tmp/tested-versions.txt"
elif command -v gh >/dev/null && gh auth status >/dev/null 2>&1; then
  gh release download -R "$repo" -p '*.whl' -p tested-versions.txt -D "$tmp"
else
  url=$(curl -fsSL "https://api.github.com/repos/$repo/releases/latest" | grep -o 'https://[^"]*\.whl' | head -1) || true
  [ -n "${url:-}" ] || { echo "I can't see the release. If the project is private, run 'gh auth login' first."; exit 1; }
  curl -fsSL "$url" -o "$tmp/$(basename "$url")"
  curl -fsSL "${url%/*}/tested-versions.txt" -o "$tmp/tested-versions.txt"
fi

# 2. Copy the person's files before anything is replaced.
if command -v peira >/dev/null && [ -d "$lab" ]; then
  code=0; peira before-update 2>"$tmp/why.txt" || code=$?
  if [ "$code" = 3 ]; then echo "Nothing was changed."; exit 0; fi
  if [ "$code" != 0 ]; then
    # The installed version can't do it, perhaps because it is broken. Copy the folder without its help.
    systemctl --user stop peira-lab 2>/dev/null || true
    mkdir -p "$lab-backups"; chmod 700 "$lab-backups"; copy="$lab-backups/$(date +%Y%m%d-%H%M%S)-update.tar.gz"
    (umask 077; tar -czf "$copy" --exclude='.lab/index.db*' --exclude='.lab/model*' -C "$(dirname "$lab")" "$(basename "$lab")") || { rm -f "$copy"; echo "A copy of your Lab couldn't be made, so nothing was changed."; exit 1; }
    echo "A copy of your Lab from before the update: $copy"
  fi
fi

# 3. Install, with exactly the versions the Lab was tested with, so a change elsewhere can't break or endanger it.
put_in() { uv tool install --force --python 3.13 --constraints "$1/tested-versions.txt" "$(ls "$1"/*.whl)[all]"; }
put_in "$tmp"
uv tool update-shell >/dev/null 2>&1 || true

# 4. Start it. A new version that doesn't start is taken out again.
code=0
if peira --version >/dev/null 2>"$tmp/why.txt"; then peira setup || code=$?; else code=4; tail -1 "$tmp/why.txt"; fi
if [ "$code" = 4 ] && [ -z "$undo" ] && [ -e "$keep/current" ]; then
  echo; echo "The new version doesn't start here, so I'm putting back the one you had. Your files are as they were."
  put_in "$keep/current"; peira setup || true
  exit 1
fi

# 5. It works: remember it, and the one before it.
if [ -n "$undo" ]; then
  now=$(readlink "$keep/current"); ln -sfn "$(readlink "$keep/previous")" "$keep/current"; ln -sfn "$now" "$keep/previous"
else
  here="$keep/versions/$(date +%Y%m%d-%H%M%S)"; mkdir -p "$here"; cp "$tmp"/*.whl "$tmp/tested-versions.txt" "$here/"
  if [ -L "$keep/current" ]; then ln -sfn "$(readlink "$keep/current")" "$keep/previous"; fi
  ln -sfn "$here" "$keep/current"
  for old in "$keep"/versions/*; do case "$old" in "$(readlink "$keep/current")"|"$(readlink "$keep/previous" || true)") ;; *) rm -rf "$old" ;; esac; done
  if [ -f "$0" ] && [ "$(readlink -f "$0")" != "$(readlink -f "$keep/install.sh" || true)" ]; then cp "$0" "$keep/install.sh"; fi
fi
if [ "$code" = 0 ] && [ -e "$keep/previous" ]; then
  echo; echo "To go back to the version before:  bash $keep/install.sh --undo"
fi
exit "$code"
