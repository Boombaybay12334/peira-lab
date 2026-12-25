# Contract between the parts

Every part is built against this file. Change it first, then the code.

## Promises (never break these)
1. Never ask the person to stop, label or fill anything in while they are reading. Every field a person can fill is optional.
2. Originals are never changed or moved.
3. Nothing leaves the laptop unless the person presses a publish or export button. No telemetry, no accounts, no language model.
4. Nothing is dropped silently: whatever is kept ends in a trail or in the tray, and the interface says which.
5. The Lab never records the screen. It sees: screenshots in a folder the person chose, moments kept with the key, files added, code run through it, PDFs opened in it, sites switched on.
6. No streaks, nagging, scores or guilt.

## Files (the truth; the index can always be rebuilt from them)
```
~/PeiraLab/            PEIRA_HOME overrides
  config.json          settings
  library/library.json documents: id, title, path of the ORIGINAL, sha256, pages, kind
  library/files/       only files uploaded through the interface
  captures/YYYY-MM/    pictures that were kept
  tray/                tray.json + pictures not placed yet
  trails/<slug>/trail.json      title, kind, created, sources[]
  trails/<slug>/events.jsonl    one event per line, oldest first
  trails/<slug>/trail.md        readable copy, regenerated
  trails/<slug>/captions/       uploaded .srt .vtt .txt
  benches/<slug>/bench.canvas   JSON Canvas 1.0
  benches/<slug>/cells/*.py     code cells
  benches/<slug>/versions/      earlier copies
  instruments/<name>/           index.js, optional data.py, instrument.json
  exports/                      PEIRA drafts
  .lab/index.db  .lab/token  .lab/pair.json  .lab/log.txt
```

## Event
```json
{"id":"e_ab12cd34ef","ts":"2026-12-25T21:40:12+05:30","trail":"deep-learning","kind":"kept",
 "source":{"type":"pdf","doc":"d_1234567890","title":"Dive into Deep Learning","page":281,
           "url":null,"second":null,"app":"Samsung Notes","from":"tab"},
 "capture":"captures/2026-12/e_ab12cd34ef.jpg","text":"words read from the picture or page",
 "caption":"","marks":["the lines the person underlined"],"confidence":0.81,"likely":false,
 "session":"s_20261225_2140","by":"you","code":null}
```
- `kind`: `read` `kept` `watched` `ran` `broke` `fixed` `wrote`
- `source.type`: `pdf` `web` `video` `photo` `code` `note`; `source.from`: `tab` `laptop` `upload`
- `read` events carry `source.pages:[from,to]` and `source.seconds`. `likely:true` = inferred ("probably read"), shown as such.
- `video` carries `url`, `second`, `title`, `course`; `text` = captions around that second.
- code events carry `code:{"cell":"c1","source":"...","output":"...","error":"...","seconds":0.4,"fixes":"e_…","diff":"..."}`
- `by` is `you` or `agent:<name>`; agent items are always labelled.

## HTTP API
Engine listens on `127.0.0.1:4777` only. Programs (the `peira` command, the extension) send the header `X-Peira-Token` to `127.0.0.1:4777`. The window lives at `http://peira.localhost:4777`, because cookies on `127.0.0.1` are shared with every other local server: `POST /api/window` (header token only) gives `{url}` with a one-time `?code=` that works once, for a minute, and sets the cookie `peira_window`, which is honoured only at that name and only for same-origin requests. Pages asked for at `127.0.0.1` are sent on to it. Any other Host is refused. Errors: `{"detail":"plain sentence"}`. JSON unless stated.

| Method, path | Body → answer |
|---|---|
| GET /api/state | `{version, library, trails, tray, meaning_search, tab:{paired,last_seen,name}, extension:{paired,last_seen}, screenshots_dir}` |
| GET /api/stream | Server-sent events: `data: {"type":"event"|"tray"|"trail"|"library"|"run"|"progress", ...}` |
| GET /api/trails | `[{slug,title,kind,created,updated,counts:{kept,read,watched,ran},sources:[…],cover:"/api/…png"|null}]`, newest first |
| POST /api/trails | `{title,kind}` kind = book, course, topic or project → trail |
| PATCH /api/trails/{slug} | `{title?,kind?}` · DELETE removes it |
| GET /api/trails/{slug} | `{trail, sessions:[{id,start,end,events:[event…]}]}` newest session first, events oldest first |
| PATCH /api/events/{id} | `{caption?,trail?}` → event · DELETE removes picture, text and index entry |
| POST /api/events/{id}/files | multipart `file` (picture, pdf, captions) → event |
| POST /api/notes | `{trail,text}` → `wrote` event |
| GET /api/tray | `[{id,ts,picture:"/api/tray/{id}/picture",text_preview,app,reason,near:{trail,title}|null,guess:{doc,title,page,confidence}|null}]` |
| POST /api/tray/{id}/place | `{trail? , new_trail_title?, doc?, page?, caption?}` → event · DELETE /api/tray/{id} |
| GET /api/library | `[{id,title,pages,kind,ready,progress,missing,trail}]` |
| POST /api/library | `{path}` (file or folder on the laptop) or multipart `file` → `{added:[…],skipped:[{path,why}]}` |
| PATCH /api/library/{id} | `{title}` · DELETE forgets the document, never the original |
| GET /api/library/{id}/file | the PDF · GET /api/library/{id}/page/{n}.png?w=900 · GET /api/library/{id}/page/{n}/text → `{text}` |
| POST /api/read | `{doc,page,seconds}` from the PDF reader (sent when leaving a page or every 30 s) |
| POST /api/keep/page | `{doc,page,selection?,caption?}` → event |
| POST /api/keep/web | `{url,title,text,selection?,scroll,picture?:dataURL}` → event |
| POST /api/keep/video | `{url,title,course?,second,duration?,captions?,picture?:dataURL,blocked:bool}` → event |
| POST /api/read/web | `{url,title,text,scroll,seconds}` only from sites switched on |
| GET /api/sites | `{sites:["docs.pytorch.org"]}` · PUT same shape |
| POST /api/trails/{slug}/captions | multipart `file`, form `source` (video url, optional) → `{cues,matched_events}` |
| GET /api/search?q=&trail=&since=&limit= | `{results:[{type:"event"|"page",event?,doc?,title,page?,snippet_html,why:[…],trail?}],took_ms,layers:["words","meaning","history"]}`; snippet_html contains only `<mark>` |
| GET /api/review | up to 3 `{event,prompt}`; empty unless switched on · POST /api/review/{event_id} `{answer:"yes"|"not_yet"|"later"}` |
| GET /api/benches | `[{slug,title,updated}]` · POST `{title}` |
| GET /api/benches/{slug} | `{slug,title,canvas,cells:{id:source},outputs:{id:run}}` · PUT `{title?,canvas,cells}` |
| GET /api/benches/{slug}/versions | `[{id,ts}]` · POST /api/benches/{slug}/versions/{id}/restore |
| POST /api/benches/{slug}/run | `{cell,source,beside?:{doc,page}}` → `{run}`; progress arrives on the stream as `{"type":"run","bench","cell","run","part":"stream"|"result"|"image"|"error"|"done",...}` |
| POST /api/benches/{slug}/interrupt · /restart | `{}` |
| GET /api/environments | `[{path,label,current}]` · PUT /api/benches/{slug}/environment `{path}` |
| GET /api/instruments | `[{name,title,about,builtin,data:bool}]` · POST `{name}` creates one |
| GET /instruments/{name}/{file} | the module and its files · POST /api/instruments/{name}/data `{params}` runs its data.py `data(params)` |
| POST /api/trails/{slug}/export | `{}` → `{path,markdown}` |
| GET/PUT /api/settings | see Settings |
| POST /api/pair/tab | → `{qr_svg,address,expires}` · POST /api/pair/extension → `{code}` · POST /api/pair/extension/claim `{code}` → `{token}` (the only call without a token; 5 tries, 2 minutes) |
| POST /api/backup | → `{path}` |

| GET /api/captures/{path} | a kept picture (path after `captures/`) |
| GET /api/asks | `[{id,ts,agent,what:"run_code"\|"add_to_bench",title,detail}]` · POST /api/asks/{id} `{allow}`; stream message `{"type":"ask"}` |

`/api/state` also returns `skipped_today` (screenshots ignored because they came from other apps), `agent`, `reader_ok`, `reader_help`, `meaning_status` (`off`, `needs download`, `preparing`, `ready`).

### Settings
```json
{"screenshots_dir":"","reading_apps":["Samsung Notes","Notes","Chrome","Samsung Internet","Internet","YouTube","Coursera","Udemy","Kindle","Readest","Moon+ Reader","Adobe Acrobat","Drive"],
 "send_all_apps":false,"check_ins":false,"meaning_search":true,"theme":"dusk","screenshot_cutoff":0.4,"sites":[],"agent":false,"ocr_language":"eng"}
```

## Tab link (the tab app talks to this, nothing else does)
A second listener on `0.0.0.0:4778`, on only while a tab is paired. Only these paths exist there.
The QR holds `peira://pair?h=<ip,ip>&p=4778&d=<device id>&k=<base64url 32-byte key>&n=<laptop name>`.
Every body is `nonce(12) || AES-256-GCM ciphertext+tag`, additional data = `<device id>|<path>`. Header `X-Peira-Device: <device id>`.
Plain contents: JSON header line (UTF-8, ends `\n`) then raw picture bytes. Header `{"t":<unix ms>,"id":"<uuid>","name":"Screenshot_….jpg","app":"Samsung Notes","taken":"ISO time"}`. The engine refuses `t` more than 14 days old or an `id` seen before (answers as if new: duplicates are fine).
- `POST /tab/hello` header only → encrypted `{"ok":true,"name":"laptop","apps":[…reading_apps],"send_all_apps":false}`
- `POST /tab/keep` header + picture → encrypted `{"ok":true,"id":"<uuid>","placed":true,"title":"Dive into Deep Learning","page":281}` or `placed:false`
Answers use the same envelope and additional data `<device id>|<path>|answer`.

## Look
PEIRA's own rules (see the PEIRA repo's docs/DESIGN.md): burnt clay, near-black and bone, amber as the one accent. **Mid-dark, never black and never cream.** No boxes around things, one solid button per screen, sentence case, plain honest words. Fonts bundled, never fetched: GFS Didot (titles), Alegreya (reading), GFS Neohellenic (interface).

The idea is a cut through the earth of what you have read. `ui/src/styles.css` holds the values.
- **Grounds.** Every trail lies on one of six: 0 sand, 1 soil, 2 red earth, 3 coal, 4 limestone, 5 shale. `ground` is saved with the trail; a new trail gets the one used least. `[data-ground]` sets all colours below it. Two lights: `dusk` (default) and `day`.
- **Beds.** Layers across the page that meet at torn edges (`Bed.tsx`, `lib/ground.ts`). Home is the cut: newest on top, older further down.
- **The strip.** Every book as the edge of its pages (`Trace.tsx`): lighter where read, fainter where probably read, amber where kept. The same on Home, a trail, the library and, upright, in the reader.

## Added on 25 December
- `POST /api/window` (header token only) → `{url}`: opens one window, once.
- Trails also carry `ground`, `traces: [{doc,title,pages,kept:[n],read:[[a,b]],likely:[[a,b]],at}]`, `spot` (the source to carry on from) and `said: {text,page,id,mark}`. `PATCH /api/trails/{slug}` takes `ground`.
- Library items also carry `trace`, `last` and `ground`.
- `GET /api/recent?limit=` → the newest things the person kept, with `trail_title`.
- `GET /api/library/{id}/find?q=` → `{pages:[{page,snippet_html}]}`, in page order; the phrase if the book has it, otherwise pages with all the words.
- Asks also carry `lines`. More than 20,000 characters, or a fourth waiting question, is refused.
- The instrument frame's `init` message also carries `look` (colours) and `fonts`.
- Instruments: the stream sends `{type:"instrument", name}` when one of the person's instruments is saved; `changed` in the list is when. The bench starts its frame again with the saved state.
- Scenes: `POST /api/instruments/{name}/scene` `{state,title,sources,guessed,replies:[{ask,answer}],theme,look}` → `{id,path,title}`, writing `exports/<id>/scene.html`. `GET /api/scenes/{id}` shows it (sealed), `PUT /api/scenes/{id}/still` `{png}` saves `still.png` beside it. In a scene the instrument finds `published: true` in its model and should leave out its controls; `model.send(x)` is answered from `replies` when the same question was asked on the bench. An instrument may export `credits(state)` → `{sources:[],guessed:[]}` to fill in the form. The bench's name is blanked.
- `/api/state` also carries `running`: titles of benches where code is running. `POST /api/backup` takes `{why:"update"}`. `POST /api/stop` (header token only) stops the Lab.
