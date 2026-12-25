# Progress

`docs/CONTRACT.md` is the source of truth for how the parts talk.

## Done and tested here
- Engine, tab link, agent door, command line, three instruments: 34 tests, including being killed over and over while taking pictures in
- Interface on the real engine in a real browser (`ui/tests/real.mjs`)
- Extension on the real engine (`extension/e2e/reallab.mjs`)
- Tab app: built and unit-tested by GitHub Actions
- Speed with 15,000 moments: search under 0.1 s, keeping under 10 ms, index rebuilt in about a second

## 25 December, round two (asked for: a much better interface, a security check, improvements)
- Security: done, see `docs/SECURITY.md`
- Interface redesign: in progress. Idea: a cut through the earth of what you have read. Mid-dark grounds (never black, never cream), one per trail; beds with torn edges; every book drawn as a strip of its pages, read ones lighter, kept ones amber.
- New data for it is in the engine already: `traces`, `said`, `spot`, `ground` on trails; `trace` on library items; `/api/recent`; `/api/library/{id}/find`

## Needs a person and real devices
- The tab app on a real tab, and what the tab really names its screenshots
- Extension on real course sites (site rules are best guesses)
- Search by meaning with the real model (couldn't be downloaded where this was built)
- `install.sh` on a real laptop

## Open
- The first release: Actions, release, Run workflow (one click by the owner)
- A stable signing key for the tab app, so updates install over the old one
- A licence, if the project is meant to be used by others
