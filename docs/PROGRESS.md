# Progress

`docs/CONTRACT.md` is the source of truth for how the parts talk.

## Done and tested here
- Engine, tab link, agent door, command line, three instruments: 44 tests, including being killed over and over while taking pictures in
- Interface on the real engine in a real browser (`ui/tests/real.mjs`)
- Extension on the real engine (`extension/e2e/reallab.mjs`)
- Tab app: built and unit-tested by GitHub Actions
- Speed with 15,000 moments: search under 0.1 s, keeping under 10 ms, index rebuilt in about a second

## 25 December, round two: done
- Security: `docs/SECURITY.md`
- Interface redesigned: see "Look" in the contract. New: page strips, contents, find in book, night page, just the page, keys list, grounds, filters on long trails, starting a trail by hand
- Books get their real title from the cover when the file doesn't say it; words cut at the end of a line are joined
- `ui/dev/demo.py` fills an empty Lab with invented reading, for looking at the interface

## Needs a person and real devices
- The tab app on a real tab, and what the tab really names its screenshots
- Extension on real course sites (site rules are best guesses)
- Search by meaning with the real model (couldn't be downloaded where this was built)
- `install.sh` on a real laptop

## Open
- The first release: Actions, release, Run workflow (one click by the owner)
- A signing key for the tab app (`tab-app/make-signing-key.sh`, run once by the owner), so updates install over the old one
- A licence, if the project is meant to be used by others
