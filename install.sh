#!/usr/bin/env bash
# Installs Peira Lab on this laptop, for this user only. Run it again to update. Nothing in ~/PeiraLab is touched.
# With a file you already have: bash install.sh peira_lab-0.9.0-py3-none-any.whl
set -euo pipefail
repo=Boombaybay12334/peira-lab
if ! command -v tesseract >/dev/null || ! tesseract --list-langs 2>/dev/null | grep -qx eng; then
  if command -v pacman >/dev/null; then echo "Peira Lab needs Tesseract to read your screenshots. This asks for your password."; sudo pacman -S --needed tesseract tesseract-data-eng
  elif command -v apt-get >/dev/null; then sudo apt-get install -y tesseract-ocr tesseract-ocr-eng
  elif command -v dnf >/dev/null; then sudo dnf install -y tesseract tesseract-langpack-eng
  else echo "Please install Tesseract with English first."; exit 1; fi
fi
if ! command -v uv >/dev/null; then
  if command -v pacman >/dev/null; then sudo pacman -S --needed uv; else echo "Please install uv first: https://docs.astral.sh/uv/"; exit 1; fi
fi
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
versions="$tmp/tested-versions.txt"
if [ $# -gt 0 ]; then cp "$1" "$tmp/"; cp "${2:-$(dirname "$0")/engine/tested-versions.txt}" "$versions" 2>/dev/null || : > "$versions"
elif command -v gh >/dev/null && gh auth status >/dev/null 2>&1; then gh release download -R "$repo" -p '*.whl' -p tested-versions.txt -D "$tmp"
else
  url=$(curl -fsSL "https://api.github.com/repos/$repo/releases/latest" | grep -o 'https://[^"]*\.whl' | head -1) || true
  [ -n "${url:-}" ] || { echo "I can't see the release. If the project is private, run 'gh auth login' first."; exit 1; }
  curl -fsSL "$url" -o "$tmp/$(basename "$url")"
  curl -fsSL "${url%/*}/tested-versions.txt" -o "$versions"
fi
# Exactly the versions the Lab was tested with, so a change elsewhere can't break or endanger it.
uv tool install --force --python 3.13 --constraints "$versions" "$(ls "$tmp"/*.whl)[all]"
uv tool update-shell >/dev/null 2>&1 || true
export PATH="$(uv tool dir --bin):$PATH"
exec peira setup
