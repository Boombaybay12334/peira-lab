# Peira Lab

**Just read. Nothing gets lost.**

Read on your tab, watch a course, write some code. When something hits you, take a normal screenshot, or press one key.
Peira Lab works out which page of which book it was, keeps your pen marks as words, and lets you find it again by half-remembering it.
You never stop to file, title, tag or copy anything.

Everything stays on your laptop, as plain files. No account, no chatbot, nothing sent anywhere.

![Where you left off: a page half out of the ground, and the whole book as a strip of its pages](docs/pictures/home.webp)

Every book is drawn as a strip of all its pages: lighter where you have read, amber where you kept something. Rest the pointer on it to see a page, click to go there.

| A trail | A bench |
|---|---|
| ![A trail](docs/pictures/trail.webp) | ![A bench](docs/pictures/bench.webp) |

## Install (Linux laptop)

```bash
curl -fsSLO https://github.com/Boombaybay12334/peira-lab/releases/latest/download/install.sh
bash install.sh
```

If the project is private: `gh auth login`, then `gh release download -R Boombaybay12334/peira-lab -p install.sh && bash install.sh`.

It asks where your books are, offers the small search model (about 70 MB, optional), starts the Lab with your laptop, and opens it.

### The tab
1. In the Lab: **Settings, Pair the tab**. A square code appears.
2. On the tab, open the [latest release](https://github.com/Boombaybay12334/peira-lab/releases/latest), download `peira-lab-tab.apk` and install it.
3. Open Peira Lab on the tab and scan the code. Both must be on the same Wi-Fi.

More in [tab-app/README.md](tab-app/README.md). If the tab can't find the laptop, it is nearly always the firewall:
`sudo ufw allow from 192.168.0.0/16 to any port 4778 proto tcp`

### The browser
1. Download `peira-lab-chrome.zip` from the same release and unzip it somewhere it can stay.
2. Open `chrome://extensions`, switch on **Developer mode**, choose **Load unpacked**, pick the folder.
3. In the Lab: **Settings, Browser extension, Show a pairing code**, and type the six numbers into the extension.

Now **Alt+K** keeps the exact second of a video with its captions, or the page you are on.

## Every day

| You do | The Lab does |
|---|---|
| Screenshot a page on the tab | Finds the book and page, keeps what you underlined or highlighted |
| Keep page 278, later page 284 | Marks 279 to 283 as probably read |
| Press K in the Lab's reader | Keeps that page, or the lines you selected |
| In the reader: C, Ctrl+F, N, F | Contents, find in the book, night page, just the page. Press ? anywhere for all the keys |
| Press Alt+K in the browser | Keeps the second of the video, or the web page |
| Drop a caption file on a course trail | Fills in the words around each moment you kept |
| `peira run train.py` | Keeps what broke, what fixed it, and which page you were on |
| Press `/` and type what you vaguely remember | Finds it, what you touched before first |

What it can't place waits in the **Tray**. Nothing disappears silently.

**Benches** put pages, code, plots and instruments on one sheet. Three instruments come with it: a training view, a comparison that
says whether a result could be luck, and a map where every place carries its source. Make your own with `peira new instrument "name"`.
They live in `~/PeiraLab/instruments`, and the bench shows your changes each time you save the file.

**Make a PEIRA draft** turns a trail into Markdown for you to finish. **Export** on an instrument turns it into a scene: one page that holds everything it needs, with its sources, what is guessed, and a still picture for phones. Your Python doesn't travel with it, only the answers it gave on your bench. Neither ever publishes anything.

## What it never does
- Record or watch your screen. The tab app only looks at new files in the Screenshots folder.
- Open screenshots from apps that aren't on your reading list. Chats and banking stay on the tab.
- Index the words of a picture it couldn't place.
- Talk to the internet, except to download the search model when you ask.
- Let an agent in. That door is off, and when open, running code still asks you every time.

## Your files
`~/PeiraLab` holds everything: each trail is a folder with a readable `trail.md`. Add it to Obsidian if you like.
`peira backup` makes a copy, one is made every week by itself, `peira restore FILE` brings one back. `peira doctor` checks the setup.

To remove the program: `systemctl --user disable --now peira-lab; uv tool uninstall peira-lab`. Your files stay until you delete them.

## Updating
Run `install.sh` again. It copies your Lab first, and if the new version doesn't start it puts back the one you had. To go back yourself: `bash ~/.local/share/peira-lab/install.sh --undo`. That changes the program only; nothing you kept since is lost.

## For agents (optional)
Switch it on in Settings, then add the command `peira agent` as an MCP server. For Claude Code: `claude mcp add peira -- peira agent`

## Safety
What was checked, what was fixed and what can't be protected against is in [docs/SECURITY.md](docs/SECURITY.md). Instruments made by other people are programs: read them before you use them.

## Limits, honestly
- It reads PDFs. For other formats, export to PDF first.
- Handwriting is kept as a picture, not turned into words. A page that is only handwriting is recognised by its looks, which works less often.
- Protected video (some course sites) gives the second and the captions, not the picture.
- Each new build of the tab app is signed differently until you make a signing key of your own, once, with `bash tab-app/make-signing-key.sh`. Without it, updating means uninstalling, installing and pairing again. Your trails are on the laptop and unaffected.

## Working on it
`engine/` Python · `ui/` React · `extension/` · `tab-app/` Kotlin. How they talk: [docs/CONTRACT.md](docs/CONTRACT.md). State: [docs/PROGRESS.md](docs/PROGRESS.md).
