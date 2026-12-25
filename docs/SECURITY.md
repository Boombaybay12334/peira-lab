# Security

What the Lab guards against, and what it can't. Checked on 25 December 2026.

## Found and fixed
| What could happen | Now |
|---|---|
| A booby-trapped PDF could run its own code in the reader (a published hole in PDF.js, GHSA-hq66-cqwq-w95j) | PDF.js updated. The page's policy also refuses code from anywhere but the built interface |
| Any other local server opened in the same browser (Jupyter, a test site) would be handed the Lab's sign-in cookie, and with it the power to run Python | The window lives at its own name, `peira.localhost`. The cookie is refused anywhere else, and requests other pages cause are refused too |
| The Lab's token was in the address the browser was started with, visible in the list of running programs and in history | A code that works once, for a minute |
| An agent could show the start of a long script and have all of it run, or hide code behind invisible characters | Too long is refused, hidden characters are written out |
| An agent could fill the Lab with questions until it stopped answering | Three at a time |
| A file dressed up as a screenshot could reach rarely used, risky picture formats | Only JPEG, PNG and WebP are opened, up to 80 million pixels |
| Text from a web page could become running code inside a notes app such as Obsidian | Everything from elsewhere is neutralised in `trail.md` |
| An instrument's folder could serve code with the Lab's own powers | Files from instruments, uploads and pictures open powerless |
| Someone on the same Wi-Fi could replay an old "kept" answer, so the tab would think a new picture was safe | The answer must name the picture |
| Someone on the same Wi-Fi could tie up the tab's door with huge or slow requests | Limits on size, time and number |
| The extension could change any caption, on any trail | Only on what it kept itself, this week |
| Backups were readable by other accounts for a moment while being written | Private from the first byte, folder included |
| The tab app was a debug build, which a computer connected by cable can open up | Release build, and an optional signing key of your own |
| New versions of other people's packages were picked up unseen at install | Exactly the tested versions are installed. Build steps are pinned too, and a weekly check looks for newly published holes |

## By design
- The Lab listens to this computer only. The tab has one separate door, open only while a tab is paired; everything on it is sealed with a key that travels in the code you scan.
- Nothing is sent to the internet, except to download the search model when you ask.

## What it can't protect you from
- A program running under your own account can read your files, the Lab's included. That is true of any program, and of an agent you give a terminal.
- `data.py` in an instrument, and code on a bench, run as you. Read an instrument made by someone else before you use it.
- Someone who photographs the pairing code while it is on the screen. Pair again and the old code is dead.
- Pillow, the picture library, has a published crash (CVE-2026-137940) in a function and a format the Lab doesn't use. There is no fixed version yet.
