# Progress

`docs/CONTRACT.md` is the source of truth for how the parts talk.

## Done and tested here
- Engine, tab link, agent door, command line, three instruments: 34 tests, including being killed over and over while taking pictures in
- Interface on the real engine in a real browser (`ui/tests/real.mjs`)
- Extension on the real engine (`extension/e2e/reallab.mjs`)
- Tab app: built and unit-tested by GitHub Actions
- Speed with 15,000 moments: search under 0.1 s, keeping under 10 ms, index rebuilt in about a second

## Needs a person and real devices
- The tab app on a real tab, and what the tab really names its screenshots
- Extension on real course sites (site rules are best guesses)
- Search by meaning with the real model (couldn't be downloaded where this was built)
- `install.sh` on a real laptop

## Open
- The first release: Actions, release, Run workflow (one click by the owner)
- A stable signing key for the tab app, so updates install over the old one
- A licence, if the project is meant to be used by others
