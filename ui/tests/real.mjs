// The whole Lab as a person meets it: real engine, real pictures, real browser. Run: node tests/real.mjs  (needs the engine's .venv)
import { chromium } from "@playwright/test";
import { spawn, execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os"; import { join, resolve } from "node:path"; import assert from "node:assert/strict";
const root = resolve(import.meta.dirname, "../.."), py = join(root, "engine/.venv/bin/python"), tmp = mkdtempSync(join(tmpdir(), "peira-")), home = join(tmp, "Lab"), shots = join(tmp, "shots"), out = process.env.SHOTS || join(tmp, "out"); mkdirSync(shots); mkdirSync(out, { recursive: true });
execFileSync(py, ["-c", `
import sys; sys.path.insert(0, ${JSON.stringify(join(root, "engine/tests"))})
from conftest import book, corpus, shot; import pypdfium2; from pathlib import Path
t = Path(${JSON.stringify(tmp)}); a = corpus(["argparse","logging","decimal","statistics"]); (t/"books").mkdir()
book(t/"books/alpha.pdf", "The Alpha Book", a, 30); book(t/"books/beta.pdf", "Gradient Notes", corpus(["email.message","datetime","random","pathlib","collections"], a), 30)
p = pypdfium2.PdfDocument(t/"books/alpha.pdf")
for i in (4, 8): (t/f"p{i}.jpg").write_bytes(shot(p[i].render(scale=2.4).to_pil(), (0, .1, 1, .75), dark=i == 8))
from PIL import Image, ImageDraw
im = Image.new("RGB", (800, 1200), "#e9efe4"); d = ImageDraw.Draw(im); [d.rounded_rectangle((60, 80+i*140, 620, 170+i*140), 20, fill="white") for i in range(7)]; im.save(t/"chat.jpg")
`]);
const port = "4799", env = { ...process.env, PEIRA_HOME: home, PEIRA_PORT: port }; delete env.http_proxy; delete env.HTTP_PROXY;
const lab = spawn(py, ["-m", "peira.cli", "start", "--quiet"], { env, stdio: "inherit", cwd: join(root, "engine") }); process.on("exit", () => lab.kill());
const base = `http://127.0.0.1:${port}`, site = `http://peira.localhost:${port}`; const wait = async (f, what, ms = 40000) => { const t = Date.now(); for (;;) { try { const v = await f(); if (v) return v; } catch {} if (Date.now() - t > ms) throw new Error("waited too long: " + what); await new Promise((r) => setTimeout(r, 200)); } };
const token = await wait(() => existsSync(join(home, ".lab/token")) && readFileSync(join(home, ".lab/token"), "utf8").trim(), "token");
const api = async (m, p, b) => { const r = await fetch(base + p, { method: m, headers: { "X-Peira-Token": token, "Content-Type": "application/json" }, body: b && JSON.stringify(b) }); if (!r.ok) throw new Error(`${m} ${p}: ${r.status} ${await r.text()}`); return r.json(); };
await wait(() => api("GET", "/api/state"), "engine");
const browser = await chromium.launch({ executablePath: process.env.CHROME || "/usr/bin/google-chrome", args: ["--no-proxy-server"] }), page = await browser.newPage({ viewport: { width: 1360, height: 900 } });
const bad = []; page.on("console", (m) => m.type() === "error" && bad.push(m.text())); page.on("pageerror", (e) => bad.push(String(e))); page.on("response", (r) => r.status() >= 400 && bad.push(`${r.status()} ${r.url()}`));
const snap = (n) => page.screenshot({ path: join(out, n + ".png") }), step = (s) => console.log("ok ", s);
try {
  const { url } = await api("POST", "/api/window"); assert(!url.includes(token)); await page.goto(url); await page.waitForLoadState("networkidle"); assert.equal(page.url(), `${site}/`); await snap("01-first"); step("opens with a one-time code, never the token");
  await api("PUT", "/api/settings", { screenshots_dir: shots }); const add = await api("POST", "/api/library", { path: join(tmp, "books") }); assert.equal(add.added.length, 2); const [a, b] = add.added.map((d) => d.id); await wait(async () => (await api("GET", "/api/library")).every((d) => d.ready), "books read in"); step("books read in");
  await new Promise((r) => setTimeout(r, 3000)); for (const [f, n] of [["p4.jpg", "Screenshot_20261225-101000_Samsung Notes.jpg"], ["p8.jpg", "Screenshot_20261225-103000_Samsung Notes.jpg"], ["chat.jpg", "Screenshot_20261225-104000_Chrome.jpg"], ["chat.jpg", "Screenshot_20261225-104100_WhatsApp.jpg"]]) writeFileSync(join(shots, n), readFileSync(join(tmp, f)));
  const trail = await wait(async () => { const t = await api("GET", "/api/trails"); return t[0]?.counts.kept === 2 && (await api("GET", "/api/tray")).length === 1 && t[0]; }, "screenshots placed"); step("screenshots from the folder found their pages, the chat went to the tray, WhatsApp was left alone");
  await page.goto(site + "/"); await page.getByText("The Alpha Book").first().waitFor(); await page.waitForTimeout(700); await snap("02-home");
  await page.goto(`${site}/t/${trail.slug}`); await page.waitForTimeout(1200); await snap("03-trail");
  await page.goto(`${site}/tray`); await page.waitForTimeout(900); await snap("04-tray"); await page.goto(`${site}/library`); await page.waitForTimeout(1200); await snap("05-library");
  await page.goto(`${site}/read/${b}?page=6`); await page.locator("canvas").first().waitFor(); await page.waitForTimeout(1500); await snap("06-reader"); await page.keyboard.press("k"); await wait(async () => (await api("GET", "/api/trails")).some((t) => t.sources.includes(b) && t.counts.kept === 1), "kept by one key"); await page.waitForTimeout(500); await snap("07-kept"); step("one key keeps the page in the reader");
  await page.keyboard.press("Control+f"); await page.keyboard.type("the"); await page.locator(".reader-side mark").first().waitFor(); await page.locator(".textLayer b").first().waitFor({ state: "attached" }); await page.keyboard.press("Escape"); step("finds words inside a book");
  await page.goto(site + "/"); const strip = page.locator(".left-off .trace, .layer .trace").first(); await strip.hover({ position: { x: 60, y: 16 } }); await page.locator(".trace-tip img").waitFor(); await strip.click({ position: { x: 60, y: 16 } }); await page.waitForURL(/\/read\//); step("the strip of pages shows and opens a page");
  const words = (await api("GET", `/api/library/${a}/page/5/text`)).text.split(/\s+/).filter((w) => /^[a-z]{6,}$/.test(w)).slice(3, 7).join(" "); await page.goto(`${site}/search?q=${encodeURIComponent(words)}`); await page.locator("mark").first().waitFor(); await page.waitForTimeout(600); await snap("08-search"); step("search");
  const bench = await api("POST", "/api/benches", { title: "Why does it diverge" }); await api("PUT", `/api/benches/${bench.slug}`, { title: bench.title, cells: { c1: "from peira_track import log\nimport math\nfor s in range(200):\n    log(s, loss=math.exp(-s/40)+.05, grad_norm=1/(1+s))\nprint('done')" }, canvas: { nodes: [
    { id: "n1", type: "text", x: 0, y: 0, width: 420, height: 380, text: "", peira: { kind: "cell", cell: "c1" } }, { id: "n2", type: "text", x: 460, y: 0, width: 560, height: 420, text: "", peira: { kind: "instrument", name: "training-view", state: {} } },
    { id: "n3", type: "text", x: 0, y: 420, width: 420, height: 420, text: "", peira: { kind: "instrument", name: "compare", state: { text: Array.from({ length: 24 }, (_, i) => `${(0.6 + (i % 7) / 50).toFixed(3)}, ${(0.63 + (i % 5) / 45).toFixed(3)}`).join("\n") } } },
    { id: "n4", type: "text", x: 460, y: 460, width: 560, height: 520, text: "", peira: { kind: "instrument", name: "map", state: { text: "Pella @ 180, 160 | Arrian 1.11\nSardis @ 520, 300 | Arrian 1.17\nTyre @ 780, 520\nPella -> Sardis : army | Arrian 1.11\nSardis -> Tyre : army" } } }], edges: [] } });
  await page.goto(`${site}/b/${bench.slug}`); await page.getByRole("button", { name: /^run/i }).first().click(); await page.getByText("done", { exact: true }).first().waitFor({ timeout: 40000 });
  await page.frameLocator('iframe[title="Instrument training-view"]').locator("svg path").first().waitFor({ timeout: 15000 }); await page.frameLocator('iframe[title="Instrument compare"]').locator(".v").waitFor(); await page.frameLocator('iframe[title="Instrument map"]').locator("svg circle").first().waitFor(); await page.waitForTimeout(600); await snap("09-bench");
  const frame = page.frames().find((f) => f.url().includes("instrument-frame")); assert.equal(await frame.evaluate(async (u) => { try { await fetch(u + "/api/state"); return "reached"; } catch { return "blocked"; } }, site), "blocked"); assert.equal(await frame.evaluate(() => { try { return parent.document.title; } catch { return "blocked"; } }), "blocked"); step("bench runs code, all three instruments draw, and they can't reach the Lab");
  await page.goto(`${site}/settings`); await page.waitForTimeout(900); await snap("10-settings"); const why = bad.filter((x) => !/fetch.*api\/state|Refused to connect|violates.*connect-src/i.test(x)); console.log(why.length ? "PROBLEMS IN THE BROWSER:\n" + [...new Set(why)].join("\n") : "ok  no errors in the browser"); if (why.length) process.exitCode = 1;
} catch (e) { await snap("99-failed"); console.error(e, bad); process.exitCode = 1; } finally { await browser.close(); lab.kill(); }
