import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { buildExtension } from "../scripts/build.mjs";
import { fixtureSite, isFree, makeClips, mockLab } from "./fixtures.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const port = (await isFree(4777)) ? 4777 : 4877;
const ext = path.join(root, "dist/test-chrome");
await buildExtension({ out: ext, api: `http://127.0.0.1:${port}`, test: true, readMs: 3000 });

const site = fixtureSite(makeClips());
await new Promise((r) => site.listen(0, r));
const at = (p, host = "localhost") => `http://${host}:${site.address().port}/${p}`;
const lab = mockLab(port);
await lab.start();

const context = await chromium.launchPersistentContext(mkdtempSync(path.join(tmpdir(), "peira-profile-")), {
  executablePath: "/usr/bin/google-chrome", headless: true, viewport: { width: 1280, height: 720 },
  args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`, "--autoplay-policy=no-user-gesture-required", "--no-sandbox"],
  ignoreDefaultArgs: ["--disable-extensions"],
});

let failed = false;
const step = async (name, fn) => {
  try { await fn(); console.log("ok  ", name); }
  catch (e) { failed = true; console.log("FAIL", name, "\n", e.message); }
};
const until = async (fn, ms = 10000) => {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) throw new Error("timed out waiting");
    await new Promise((r) => setTimeout(r, 100));
  }
};

try {
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent("serviceworker"));
  const id = new URL(worker.url()).host;
  const tabOf = (url) => worker.evaluate(async (u) => (await chrome.tabs.query({})).find((t) => t.url === u).id, url);
  const keep = (url) => worker.evaluate(async (u) => peiraKeep((await chrome.tabs.query({})).find((t) => t.url === u)), url);
  const page = context.pages()[0] ?? (await context.newPage());
  const play = async (frame, second) => {
    await frame.evaluate(async (s) => {
      const v = document.querySelector("video");
      if (v.readyState < 1) await new Promise((r) => v.addEventListener("loadedmetadata", r, { once: true }));
      v.currentTime = s;
      await new Promise((r) => v.addEventListener("seeked", r, { once: true }));
      await v.play();
    }, second);
  };
  const open = async (name) => { await page.goto(at(name)); await page.bringToFront(); };
  const lastVideo = () => lab.of("POST /api/keep/video").at(-1);
  const pictureStats = (dataUrl) => page.evaluate(async (src) => {
    const img = new Image(); img.src = src; await img.decode();
    const c = document.createElement("canvas"); c.width = img.width; c.height = img.height;
    const g = c.getContext("2d"); g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, c.width, c.height).data;
    let lit = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i] + d[i + 1] + d[i + 2] > 90) lit++;
    return { width: img.width, height: img.height, lit: lit / (d.length / 4) };
  }, dataUrl);

  const popup = await context.newPage();
  await step("pairing through the popup", async () => {
    await popup.goto(`chrome-extension://${id}/popup.html`);
    await popup.fill("#code", "4821");
    await popup.click("#pair button");
    await popup.locator("#state", { hasText: "Connected to the Lab" }).waitFor();
  });

  await step("keep a video: link, captions, picture; video keeps playing, focus stays", async () => {
    await open("video.html");
    await play(page, 12);
    await page.evaluate(() => document.querySelector("video").focus());
    const said = await keep(at("video.html"));
    const k = lastVideo();
    assert.match(said, /^Kept, 0:1\d$/);
    assert.ok(k.second >= 12 && k.second < 20, `second ${k.second}`);
    assert.equal(k.duration, 120);
    assert.equal(k.title, "Lecture 3");
    assert.match(k.captions, /first line about gradients\nthen the learning rate/);
    assert.doesNotMatch(k.captions, /far away/);
    assert.equal(k.blocked, false);
    assert.ok(k.picture.startsWith("data:image/jpeg"));
    const s = await pictureStats(k.picture);
    assert.equal(s.width, 640);
    assert.ok(s.lit > 0.2, `lit ${s.lit}`);
    const state = await page.evaluate(() => {
      const v = document.querySelector("video"), note = document.querySelector("peira-note");
      return { paused: v.paused, mode: v.textTracks[0].mode, focus: document.activeElement.tagName, note: !!note, open: note?.shadowRoot };
    });
    assert.deepEqual(state, { paused: false, mode: "disabled", focus: "VIDEO", note: true, open: null });
    await page.screenshot({ path: path.join(root, "dist/e2e-toast.png") });
    await page.waitForSelector("peira-note", { state: "detached", timeout: 4000 });
  });

  await step("cross-origin video file: screenshot fallback gives a picture", async () => {
    await open("tainted.html");
    await play(page, 30);
    await keep(at("tainted.html"));
    const k = lastVideo();
    assert.equal(k.title, "Other origin");
    assert.equal(k.blocked, false);
    const s = await pictureStats(k.picture);
    assert.ok(s.lit > 0.2 && s.width >= 600, JSON.stringify(s));
  });

  await step("black video: no picture, blocked", async () => {
    await open("black.html");
    await play(page, 5);
    await keep(at("black.html"));
    const k = lastVideo();
    assert.equal(k.title, "Dark");
    assert.equal(k.picture, undefined);
    assert.equal(k.blocked, true);
  });

  await step("player in a cross-origin frame", async () => {
    await open("embed.html");
    const frame = await until(() => page.frames().find((f) => f.url().includes("127.0.0.1") && f.url().endsWith("video.html")));
    await frame.waitForSelector("video");
    await play(frame, 25);
    await keep(at("embed.html"));
    const k = lastVideo();
    assert.equal(k.title, "Course week 2");
    assert.equal(k.url, at("embed.html"));
    assert.match(k.captions, /learning rate/);
    assert.ok((await pictureStats(k.picture)).lit > 0.2);
  });

  await step("keep a web page without typed text", async () => {
    await open("article.html");
    assert.equal(await keep(at("article.html")), "Kept");
    const k = lab.of("POST /api/keep/web").at(-1);
    assert.match(k.text, /Gradient descent/);
    assert.doesNotMatch(k.text, /typed secret|menu words/);
    assert.equal(k.scroll, 0);
  });

  await step("caption line from the popup reaches the event", async () => {
    await popup.reload();
    await popup.fill("#caption", "come back to this");
    await popup.press("#caption", "Enter");
    await until(() => lab.calls.find((c) => c.route.startsWith("PATCH /api/events/") && c.body.caption === "come back to this"));
  });

  await step("nothing is recorded before a site is switched on", async () => {
    await open("article.html");
    await page.waitForTimeout(5000);
    await page.goto("about:blank");
    assert.equal(lab.of("POST /api/read/web").length, 0);
    assert.equal((await worker.evaluate(() => chrome.scripting.getRegisteredContentScripts())).length, 0);
  });

  await step("switch localhost on from the popup", async () => {
    await open("article.html");
    await popup.goto(`chrome-extension://${id}/popup.html?tab=${await tabOf(at("article.html"))}`);
    await popup.locator("#site").check();
    await until(() => lab.sites.includes("localhost"));
    await until(async () => (await worker.evaluate(() => chrome.scripting.getRegisteredContentScripts())).length);
  });

  await step("read record on the switched-on site only; password page skipped", async () => {
    lab.calls.length = 0;
    await open("article.html");
    const first = await until(() => lab.of("POST /api/read/web")[0]);
    assert.equal(first.url, at("article.html"));
    assert.match(first.text, /Gradient descent/);
    assert.doesNotMatch(first.text, /typed secret/);
    assert.ok(first.seconds >= 3);
    await open("login.html");
    await page.waitForTimeout(6000);
    await page.goto(at("article.html", "127.0.0.1"));
    await page.bringToFront();
    await page.waitForTimeout(6000);
    await page.goto("about:blank");
    await page.waitForTimeout(500);
    const urls = lab.of("POST /api/read/web").map((b) => b.url);
    assert.ok(urls.every((u) => u === at("article.html")), urls.join(" "));
  });

  await step("switching off stops it", async () => {
    await open("article.html");
    await popup.goto(`chrome-extension://${id}/popup.html?tab=${await tabOf(at("article.html"))}`);
    await popup.locator("#site").uncheck();
    await until(() => !lab.sites.includes("localhost"));
    await page.bringToFront();
    lab.calls.length = 0;
    await page.waitForTimeout(5000);
    await page.goto("about:blank");
    await page.waitForTimeout(500);
    assert.equal(lab.of("POST /api/read/web").length, 0);
  });

  await step("an item the Lab refuses is kept and shown, not dropped", async () => {
    await open("article.html");
    lab.refuse = 400;
    assert.match(await keep(at("article.html")), /wouldn't take this one/);
    lab.refuse = 0;
    await popup.goto(`chrome-extension://${id}/popup.html`);
    await popup.locator("#refused-text", { hasText: "Not this one" }).waitFor();
    await popup.click("#retry");
    await until(async () => (await worker.evaluate(() => peiraQueue())).length === 0);
  });

  await step("Lab down: saved, then sent by the alarm with no one touching it", async () => {
    await popup.goto("about:blank");
    await lab.stop();
    await open("article.html");
    assert.equal(await keep(at("article.html")), "The Lab isn't running, saved here and will be sent later");
    assert.equal((await worker.evaluate(() => peiraQueue())).length, 1);
    lab.calls.length = 0;
    await lab.start();
    await until(() => lab.of("POST /api/keep/web").length === 1, 90000);
    await until(async () => (await worker.evaluate(() => peiraQueue())).length === 0);
  });

  await popup.goto(`chrome-extension://${id}/popup.html`);
  await popup.locator("#state", { hasText: "Connected" }).waitFor();
  await popup.setViewportSize({ width: 308, height: 420 });
  writeFileSync(path.join(root, "dist/e2e-popup.png"), await popup.screenshot());
} finally {
  await context.close();
  await lab.stop().catch(() => {});
  site.close();
}
console.log(failed ? "e2e FAILED" : "e2e passed", `(mock Lab on ${port})`);
process.exit(failed ? 1 : 0);
