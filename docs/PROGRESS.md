# Progress

For whoever picks this up next. `docs/CONTRACT.md` is the source of truth for how the parts talk.

## Done
- Engine modules, server, tab link, agent door, command line, three built-in instruments
- Tab app code (`tab-app/`), browser extension (`extension/`)
- First test suite (`engine/tests`): `cd engine && .venv/bin/python -m pytest -q`

## In progress
- Four failing tests: a stranger's page matching a book, pictures lost when killed mid-way, search order for transcripts, shared crypto vectors
- Interface (`ui/`), built by a helper; output goes to `engine/peira/web`

## Next
1. Tab app build green on GitHub Actions
2. Interface and extension against the real engine, end to end, with screenshots looked at
3. Engine CI workflow, README, LICENSE, CLAUDE.md, install steps; UI bundled in the wheel
4. Release zip of the extension, APK, final honest report

## Not verified
Real tab screenshots, the app on a real tab, real course sites, the meaning model download.
