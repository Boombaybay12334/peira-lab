# For agents working on Peira Lab
- Read `docs/CONTRACT.md` before changing how parts talk, and `docs/PROGRESS.md` for what is done.
- The person is the focus. Never add a required field, a streak, a nag, or anything that needs a chatbot.
- Never record the screen. Never index the words of an unplaced picture. Never lose a picture: it ends on a page or in the tray.
- Files in `~/PeiraLab` are the truth; `.lab/index.db` must always be rebuildable from them.
- No private books, screenshots or paths in the repo. Tests make their own PDFs.
- Tests: `cd engine && .venv/bin/python -m pytest -q`; `cd ui && npm run build && npx vitest run && node tests/real.mjs`; `cd extension && npm test && node e2e/reallab.mjs`
- After changing `install.sh` or `peira setup`: `bash engine/tests/updates.sh`
- Release: set the version in `engine/pyproject.toml` and `engine/peira/__init__.py`, then the person runs the release workflow (Actions, release, Run workflow).
