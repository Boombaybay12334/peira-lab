// A pretend engine for development and tests: plain node, no packages.
// Serves every endpoint in docs/CONTRACT.md and, if built, the interface itself.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import * as fx from "./fixtures.mjs";

const PORT = Number(process.env.PORT || 4777);
const WEB = new URL("../../engine/peira/web/", import.meta.url).pathname;
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".woff2": "font/woff2", ".woff": "font/woff", ".wasm": "application/wasm", ".svg": "image/svg+xml", ".json": "application/json" };

let db;
function reset(empty = false) {
  const bench = fx.bench();
  db = {
    events: empty ? [] : fx.events(),
    trails: empty ? [] : structuredClone(fx.TRAILS),
    docs: empty ? [] : structuredClone(fx.DOCS),
    tray: empty ? [] : fx.trayItems(),
    benches: { [bench.slug]: bench },
    versions: [{ id: "v1", ts: fx.at(1, 18, 0), snapshot: structuredClone(bench) }],
    settings: fx.settings(),
    sites: ["docs.pytorch.org", "d2l.ai"],
    asks: [],
    reviewed: new Set(),
    log: [],
  };
}
reset(process.argv.includes("--empty"));

const clients = new Set();
const emit = (msg) => clients.forEach((res) => res.write(`data: ${JSON.stringify(msg)}\n\n`));

const json = (res, body, status = 200) => {
  res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" });
  res.end(JSON.stringify(body));
};
const send = (res, type, body) => {
  res.writeHead(200, { "content-type": type, "cache-control": "no-store" });
  res.end(body);
};
const fail = (res, status, detail) => json(res, { detail }, status);

async function readBody(req) {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const raw = Buffer.concat(chunks);
  if ((req.headers["content-type"] || "").startsWith("multipart/")) {
    const text = raw.toString("latin1");
    const filename = /filename="([^"]*)"/.exec(text)?.[1];
    return { filename: filename && Buffer.from(filename, "latin1").toString("utf8") };
  }
  return raw.length ? JSON.parse(raw.toString("utf8")) : {};
}

const newEvent = (trail, kind, source, extra = {}) => {
  const e = { id: `e_new${db.events.length + 1}`, ts: new Date().toISOString(), trail, kind, source, capture: null, files: [], text: "", caption: "", marks: [], by: "you", code: null, likely: false, ...extra };
  db.events.push(e);
  emit({ type: "event" });
  return e;
};

const eventsOf = (slug) => db.events.filter((e) => e.trail === slug).sort((a, b) => a.ts.localeCompare(b.ts));
function trailInfo(t) {
  const list = eventsOf(t.slug);
  const counts = {};
  for (const e of list) if (["kept", "read", "watched", "ran"].includes(e.kind)) counts[e.kind] = (counts[e.kind] || 0) + 1;
  const pictured = [...list].reverse().find((e) => e.capture);
  const mine = [...list].reverse().filter((e) => !e.by?.startsWith("agent:"));
  const said = mine.find((e) => e.marks?.length || e.caption || e.kind === "wrote");
  const docs = [...new Set(list.map((e) => e.source.doc).filter(Boolean))];
  return {
    ground: 1, ...t,
    spot: mine.find((e) => (e.source.doc && e.source.page) || (e.source.type === "video" && e.source.url))?.source ?? null,
    said: said ? { text: said.marks?.[0] ?? (said.caption || said.text), page: said.source.page ?? null, id: said.id, mark: !!said.marks?.length } : null,
    traces: docs.map(traceOf).filter(Boolean), last: list.at(-1) ?? null, updated: list.at(-1)?.ts || t.created, counts, sources: docs, cover: pictured ? `/api/captures/${pictured.capture.slice(9)}` : null,
  };
}
function traceOf(id) {
  const d = db.docs.find((d) => d.id === id);
  if (!d) return null;
  const mine = db.events.filter((e) => e.source.doc === id && e.source.page);
  const spans = (likely) => mine.filter((e) => e.kind === "read" && !!e.likely === likely).map((e) => e.source.pages ?? [e.source.page, e.source.page]);
  return { doc: id, title: d.title, pages: d.pages, kept: [...new Set(mine.filter((e) => e.kind !== "read").map((e) => e.source.page))].sort((a, b) => a - b), read: spans(false), likely: spans(true), at: mine.at(-1)?.source.page ?? null };
}
// A sitting ends after ninety quiet minutes.
function sessions(slug) {
  const out = [];
  for (const e of eventsOf(slug)) {
    const last = out.at(-1);
    if (last && new Date(e.ts) - new Date(last.end) < 90 * 60_000) {
      last.events.push(e);
      last.end = e.ts;
    } else out.push({ id: `s_${e.id}`, start: e.ts, end: e.ts, events: [e] });
    e.session = out.at(-1).id;
  }
  return out.reverse();
}

function search(q, since) {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");
  const snippet = (text) => {
    const low = text.toLowerCase();
    const i = Math.max(0, low.indexOf(words[0]) - 40);
    let s = esc((i ? "…" : "") + text.slice(i, i + 130));
    for (const w of words) s = s.replace(new RegExp(w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi"), "<mark>$&</mark>");
    return s;
  };
  const all = (text) => words.every((w) => text.toLowerCase().includes(w));
  const results = [];
  for (const e of [...db.events].reverse()) {
    if (since && e.ts < since) continue;
    const text = [e.marks?.join(" "), e.caption, e.text].filter(Boolean).join(" ");
    if (all(text)) results.push({ type: "event", event: e, title: e.source.title, page: e.source.page ?? undefined, snippet_html: snippet(text), why: ["words"], trail: e.trail });
  }
  for (const d of db.docs.filter((d) => !d.missing)) {
    for (let n = 1; n <= 6 && !since; n++) {
      const text = `${fx.heading(d.id, n)}. ${fx.pageLines(d.id, n).join(" ")}`;
      if (all(text)) {
        results.push({ type: "page", doc: d.id, title: d.title, page: n, snippet_html: snippet(text), why: ["words"] });
        break;
      }
    }
  }
  return { results, took_ms: 4, layers: ["words"] };
}

async function run(bench, cell, source) {
  const id = `r_${Date.now()}`;
  const part = (p, extra = {}) => emit({ type: "run", bench, cell, run: id, part: p, ...extra });
  setTimeout(() => {
    if (/raise|boom/.test(source)) part("error", { traceback: "Traceback (most recent call last):\nRuntimeError: boom" });
    else {
      part("stream", { name: "stdout", text: "0 3.2\n1 2.56\n" });
      setTimeout(() => {
        part("stream", { name: "stdout", text: "2 2.048\n3 1.638\n4 1.311\n" });
        if (/plot|print/.test(source)) part("image", { mime: "image/svg+xml", data: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="360" height="130"><rect width="360" height="130" fill="#fbf7ee"/><path d="M20 15 L90 55 L160 80 L230 95 L340 108" fill="none" stroke="#a4551c" stroke-width="3"/><path d="M20 10V115H345" fill="none" stroke="#6d5644"/></svg>').toString("base64") });
        part("done");
      }, 120);
      return;
    }
    part("done");
  }, 120);
  return id;
}

async function api(req, res, url) {
  const path = url.pathname;
  const m = req.method;
  let x;
  const is = (method, re) => m === method && (x = re.exec(path));
  if (path === "/api/stream") {
    res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store" });
    res.write(": hello\n\n");
    clients.add(res);
    req.on("close", () => clients.delete(res));
    return;
  }
  const body = m === "GET" || m === "DELETE" ? {} : await readBody(req);
  if (m !== "GET") db.log.push({ method: m, path, body });

  // Only the mock has these: tests use them to set things up and look inside.
  if (is("POST", /^\/api\/_reset$/)) return reset(body.empty), json(res, {});
  if (is("GET", /^\/api\/_log$/)) return json(res, db.log);
  if (is("POST", /^\/api\/_ask$/)) {
    db.asks.push({ id: `a_${db.asks.length + 1}`, ts: new Date().toISOString(), agent: "claude", what: "run_code", title: "To check the step size in the descent bench.", detail: "lr = 1.1\nw = 4.0\nfor step in range(10):\n    w -= lr * 2 * w\nprint(w)" });
    return emit({ type: "ask" }), json(res, {});
  }

  if (is("GET", /^\/api\/state$/)) return json(res, { version: "0.1.0-mock", library: db.docs.length, trails: db.trails.length, tray: db.tray.length, meaning_search: db.settings.meaning_search, meaning_status: "ready", tab: { paired: db.trails.length > 0, last_seen: db.trails.length ? fx.at(0, 11, 20) : null, name: "Galaxy Tab" }, extension: { paired: false, last_seen: null }, screenshots_dir: db.settings.screenshots_dir, skipped_today: db.trails.length ? 2 : 0, agent: db.settings.agent, reader_ok: true, reader_help: "" });
  if (is("GET", /^\/api\/trails$/)) return json(res, db.trails.map(trailInfo).sort((a, b) => b.updated.localeCompare(a.updated)));
  if (is("POST", /^\/api\/trails$/)) {
    const t = { slug: body.title.toLowerCase().replace(/[^a-z0-9]+/g, "-"), title: body.title, kind: body.kind, created: new Date().toISOString() };
    db.trails.push(t);
    return json(res, trailInfo(t));
  }
  if ((x = /^\/api\/trails\/([^/]+)(\/captions|\/export)?$/.exec(path))) {
    const t = db.trails.find((t) => t.slug === x[1]);
    if (!t) return fail(res, 404, "There is no trail by that name.");
    if (x[2] === "/captions") return json(res, { cues: 214, matched_events: 2 });
    if (x[2] === "/export") return json(res, { path: `~/PeiraLab/exports/${t.slug}.md`, markdown: `# ${t.title}\n\n## What I kept\n\n> When the step is too large the loss climbs instead of falling.\n\nPage 281.\n\n## What I tried\n\nThe first run broke because the rate had no value.\n` });
    if (m === "PATCH") Object.assign(t, body);
    if (m === "DELETE") return (db.trails = db.trails.filter((o) => o !== t)), json(res, {});
    if (m === "PATCH") return json(res, trailInfo(t));
    return json(res, { trail: trailInfo(t), sessions: sessions(t.slug) });
  }
  if ((x = /^\/api\/events\/([^/]+)(\/files)?$/.exec(path))) {
    const e = db.events.find((e) => e.id === x[1]);
    if (!e) return fail(res, 404, "That moment is gone.");
    if (x[2]) e.files = [...(e.files || []), `captures/2026-12/added-${body.filename}`];
    else if (m === "PATCH") Object.assign(e, body);
    else if (m === "DELETE") db.events = db.events.filter((o) => o !== e);
    emit({ type: "event" });
    return json(res, m === "DELETE" ? {} : e);
  }
  if (is("POST", /^\/api\/notes$/)) return json(res, newEvent(body.trail, "wrote", { type: "note", from: "laptop" }, { text: body.text }));
  if (is("GET", /^\/api\/captures\/(.+)$/)) {
    const name = decodeURIComponent(x[1]).split("/").pop();
    const p = /^page-(d_\d+)-(\d+)/.exec(name);
    return send(res, "image/svg+xml", p ? fx.pageSvg(p[1], Number(p[2]), true) : fx.videoSvg());
  }

  if (is("GET", /^\/api\/tray$/)) return json(res, db.tray);
  if (is("GET", /^\/api\/tray\/([^/]+)\/picture$/)) return send(res, "image/svg+xml", x[1] === "t_2" ? fx.videoSvg() : fx.pageSvg("d_1234567890", x[1] === "t_1" ? 281 : 7));
  if (is("POST", /^\/api\/tray\/([^/]+)\/place$/)) {
    const item = db.tray.find((i) => i.id === x[1]);
    if (!item) return fail(res, 404, "That picture is no longer in the tray.");
    db.tray = db.tray.filter((i) => i !== item);
    let trail = body.trail || db.docs.find((d) => d.id === body.doc)?.trail;
    if (body.new_trail_title) {
      trail = body.new_trail_title.toLowerCase().replace(/[^a-z0-9]+/g, "-");
      db.trails.push({ slug: trail, title: body.new_trail_title, kind: "topic", created: new Date().toISOString() });
    }
    emit({ type: "tray" });
    return json(res, newEvent(trail, "kept", { type: body.doc ? "pdf" : "photo", doc: body.doc, page: body.page, from: "tab" }, { caption: body.caption || "" }));
  }
  if (is("DELETE", /^\/api\/tray\/([^/]+)$/)) return (db.tray = db.tray.filter((i) => i.id !== x[1])), emit({ type: "tray" }), json(res, {});

  if (is("GET", /^\/api\/library$/)) return json(res, db.docs.map((d) => ({ ...d, trace: traceOf(d.id), ground: 1, last: null })));
  if (is("GET", /^\/api\/recent$/)) return json(res, [...db.events].reverse().filter((e) => ["kept", "watched", "wrote"].includes(e.kind) && !e.by?.startsWith("agent:")).slice(0, 12).map((e) => ({ ...e, trail_title: db.trails.find((t) => t.slug === e.trail)?.title ?? "" })));
  if (is("GET", /^\/api\/library\/([^/]+)\/find$/)) {
    const q = (url.searchParams.get("q") ?? "").toLowerCase();
    const pages = Array.from({ length: db.docs.find((d) => d.id === x[1])?.pages ?? 0 }, (_, i) => i + 1).filter((n) => fx.pageLines(x[1], n).join(" ").toLowerCase().includes(q)).slice(0, 200);
    return json(res, { pages: pages.map((page) => ({ page, snippet_html: `<mark>${q.replace(/[<&]/g, "")}</mark>` })) });
  }
  if (is("POST", /^\/api\/library$/)) {
    const name = body.filename || body.path || "";
    if (!/(\.pdf|\/|Books)$/i.test(name)) return json(res, { added: [], skipped: [{ path: name, why: "It is not a PDF." }] });
    const d = { id: `d_${db.docs.length}000000000`, title: name.split("/").filter(Boolean).pop().replace(/\.pdf$/i, ""), pages: 12, kind: "pdf", ready: true, progress: 1, missing: false, trail: null };
    db.docs.push(d);
    emit({ type: "library" });
    return json(res, { added: [d], skipped: [] });
  }
  if (is("GET", /^\/api\/library\/([^/]+)\/file$/)) return send(res, "application/pdf", fx.makePdf(x[1]));
  if (is("GET", /^\/api\/library\/([^/]+)\/page\/(\d+)\.png$/)) return send(res, "image/svg+xml", fx.pageSvg(x[1], Number(x[2])));
  if (is("GET", /^\/api\/library\/([^/]+)\/page\/(\d+)\/text$/)) return json(res, { text: fx.pageLines(x[1], Number(x[2])).join("\n") });
  if (is("PATCH", /^\/api\/library\/([^/]+)$/)) return json(res, Object.assign(db.docs.find((d) => d.id === x[1]), body));
  if (is("DELETE", /^\/api\/library\/([^/]+)$/)) return (db.docs = db.docs.filter((d) => d.id !== x[1])), json(res, {});

  if (is("POST", /^\/api\/read$/) || is("POST", /^\/api\/read\/web$/)) return json(res, {});
  if (is("POST", /^\/api\/keep\/page$/)) {
    const d = db.docs.find((d) => d.id === body.doc);
    return json(res, newEvent(d?.trail || "deep-learning", "kept", { type: "pdf", doc: body.doc, title: d?.title, page: body.page, from: "laptop" }, { capture: `captures/2026-12/page-${body.doc}-${body.page}.svg`, marks: body.selection ? [body.selection] : [] }));
  }
  if (is("POST", /^\/api\/keep\/(web|video)$/)) return json(res, newEvent("deep-learning", x[1] === "video" ? "watched" : "kept", { type: x[1], url: body.url, title: body.title, second: body.second, from: "laptop" }));
  if (path === "/api/sites") return (m === "PUT" && (db.sites = body.sites)), json(res, { sites: db.sites });

  if (is("GET", /^\/api\/search$/)) return json(res, search(url.searchParams.get("q") || "", url.searchParams.get("since")));
  if (is("GET", /^\/api\/review$/)) {
    const e = db.events.find((e) => e.marks?.length && !db.reviewed.has(e.id));
    return json(res, db.settings.check_ins && e ? [{ event: e, prompt: "Why does a step that is too large make the loss climb?" }] : []);
  }
  if (is("POST", /^\/api\/review\/([^/]+)$/)) return db.reviewed.add(x[1]), json(res, {});

  if (is("GET", /^\/api\/asks$/)) return json(res, db.asks);
  if (is("POST", /^\/api\/asks\/([^/]+)$/)) return (db.asks = db.asks.filter((a) => a.id !== x[1])), emit({ type: "ask" }), json(res, {});

  if (is("GET", /^\/api\/benches$/)) return json(res, Object.values(db.benches).map(({ slug, title, updated }) => ({ slug, title, updated })));
  if (is("POST", /^\/api\/benches$/)) {
    let slug = body.title.toLowerCase().replace(/[^a-z0-9]+/g, "-") || "bench";
    while (db.benches[slug]) slug += "-2";
    db.benches[slug] = { slug, title: body.title, updated: new Date().toISOString(), canvas: { nodes: [], edges: [] }, cells: {}, outputs: {} };
    return json(res, db.benches[slug]);
  }
  if ((x = /^\/api\/benches\/([^/]+)(\/.*)?$/.exec(path))) {
    const b = db.benches[x[1]];
    if (!b) return fail(res, 404, "There is no bench by that name.");
    const rest = x[2] || "";
    if (!rest && m === "PUT") return Object.assign(b, body, { updated: new Date().toISOString() }), json(res, {});
    if (!rest) return json(res, b);
    if (rest === "/versions") return json(res, db.versions.map(({ id, ts }) => ({ id, ts })));
    if (rest.endsWith("/restore")) {
      const v = db.versions.find((v) => rest.includes(`/${v.id}/`));
      return Object.assign(b, structuredClone(v.snapshot)), json(res, {});
    }
    if (rest === "/run") return json(res, { run: await run(b.slug, body.cell, body.source) });
    return json(res, {});
  }
  if (is("GET", /^\/api\/environments$/)) return json(res, [{ path: "/home/you/.venv", label: "Study Python 3.12", current: true }, { path: "/usr", label: "System Python", current: false }]);

  if (is("GET", /^\/api\/instruments$/)) return json(res, fx.INSTRUMENTS.map(({ source: _, ...i }) => i));
  if (is("POST", /^\/api\/instruments$/)) return fx.INSTRUMENTS.push({ name: body.name, title: body.name, about: "", builtin: false, data: false, source: 'export default { render({ el }) { el.textContent = "A new instrument. Edit index.js to begin."; } };' }), json(res, {});
  if (is("POST", /^\/api\/instruments\/([^/]+)\/data$/)) return json(res, { echo: body.params });

  if (is("POST", /^\/api\/trails\/([^/]+)\/export$/)) return json(res, {});
  if (path === "/api/settings") {
    if (m === "PUT") db.settings = body;
    return json(res, db.settings);
  }
  if (is("POST", /^\/api\/pair\/tab$/)) {
    let cells = "";
    for (let y = 0; y < 29; y++) for (let x2 = 0; x2 < 29; x2++) if ((x2 * 7 + y * 13 + x2 * y) % 5 < 2) cells += `M${x2} ${y}h1v1h-1z`;
    return json(res, { qr_svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 29 29"><path d="${cells}"/></svg>`, address: "192.168.1.20:4778", expires: fx.at(0, 23, 0) });
  }
  if (is("POST", /^\/api\/pair\/extension$/)) return json(res, { code: "482 193" });
  if (is("POST", /^\/api\/pair\/extension\/claim$/)) return json(res, { token: "mock" });
  if (is("POST", /^\/api\/backup$/)) return json(res, { path: "~/PeiraLab/exports/backup.zip" });
  return fail(res, 404, "The mock does not know that address.");
}

createServer(async (req, res) => {
  const url = new URL(req.url, "http://127.0.0.1");
  try {
    if (url.pathname.startsWith("/api/")) return await api(req, res, url);
    let x;
    if ((x = /^\/instruments\/([^/]+)\/index\.js$/.exec(url.pathname))) {
      const i = fx.INSTRUMENTS.find((i) => i.name === x[1]);
      return i ? send(res, "text/javascript", i.source) : fail(res, 404, "No such instrument.");
    }
    const file = join(WEB, normalize(url.pathname));
    const found = file.startsWith(WEB) && extname(file) ? await readFile(file).catch(() => null) : null;
    if (found) return send(res, TYPES[extname(file)] || "application/octet-stream", found);
    const index = await readFile(join(WEB, "index.html")).catch(() => null);
    return index ? send(res, "text/html", index) : fail(res, 404, "Build the interface first: npm run build");
  } catch (e) {
    console.error(e);
    fail(res, 500, "The mock stumbled.");
  }
}).listen(PORT, "127.0.0.1", () => console.log(`Mock Lab on http://127.0.0.1:${PORT}`));
