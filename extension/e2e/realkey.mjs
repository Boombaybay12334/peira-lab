// The release build (no test hooks, no extra permissions), a headed browser and a real Alt+K.
// Run with: xvfb-run -a node e2e/realkey.mjs
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { buildExtension } from "../scripts/build.mjs";
import { fixtureSite, isFree, makeClips, mockLab } from "./fixtures.mjs";

const dir = path.dirname(fileURLToPath(import.meta.url));
const port = (await isFree(4777)) ? 4777 : 4877;
const ext = path.resolve(dir, "../dist/realkey-chrome");
await buildExtension({ out: ext, api: `http://127.0.0.1:${port}` });
const site = fixtureSite(makeClips());
await new Promise((r) => site.listen(0, r));
const at = (p) => `http://localhost:${site.address().port}/${p}`;
const lab = mockLab(port);
await lab.start();

const context = await chromium.launchPersistentContext(mkdtempSync(path.join(tmpdir(), "peira-profile-")), {
  executablePath: "/usr/bin/google-chrome", headless: false, viewport: null,
  args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`, "--autoplay-policy=no-user-gesture-required", "--no-sandbox", "--window-position=0,0", "--window-size=1280,900"],
  ignoreDefaultArgs: ["--disable-extensions"],
});
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
try {
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent("serviceworker"));
  const id = new URL(worker.url()).host;
  console.log("shortcut:", await worker.evaluate(async () => (await chrome.commands.getAll()).find((c) => c.name === "keep").shortcut));
  const page = context.pages()[0];
  await page.goto(`chrome-extension://${id}/popup.html`);
  await page.fill("#code", "4821");
  await page.click("#pair button");
  await page.locator("#state", { hasText: "Connected" }).waitFor();

  const press = async (route) => {
    const before = lab.of(route).length;
    await page.bringToFront();
    await wait(500);
    execFileSync("python3", ["-I", path.join(dir, "xkey.py")]);
    for (let i = 0; i < 100 && lab.of(route).length === before; i++) await wait(100);
    assert.equal(lab.of(route).length, before + 1, `nothing arrived on ${route}`);
    return lab.of(route).at(-1);
  };
  const play = async (name) => {
    await page.goto(at(name));
    await page.evaluate(async () => {
      const v = document.querySelector("video");
      v.currentTime = 12;
      await v.play();
    });
    await wait(500);
  };

  await play("video.html");
  const k = await press("POST /api/keep/video");
  assert.match(k.captions, /first line about gradients/);
  assert.ok(k.picture?.startsWith("data:image/jpeg"));
  console.log("ok   Alt+K keeps a video with captions and picture");

  await play("tainted.html");
  const t = await press("POST /api/keep/video");
  console.log("ok   Alt+K on a cross-origin file: picture by screenshot:", !!t.picture, "blocked:", t.blocked);

  // A player on another origin, with only what activeTab gives: report what happens.
  await page.goto(at("embed.html"));
  const frame = page.frames()[1];
  await frame.waitForSelector("video");
  await frame.evaluate(async () => { const v = document.querySelector("video"); v.currentTime = 25; await v.play(); });
  const before = lab.calls.length;
  await page.bringToFront();
  execFileSync("python3", ["-I", path.join(dir, "xkey.py")]);
  await wait(5000);
  const sent = lab.calls.slice(before).find((c) => c.route.startsWith("POST /api/keep/"));
  console.log("info cross-origin player frame without permission ->", sent?.route, "picture:", !!sent?.body.picture, "captions:", !!sent?.body.captions);
  assert.ok(sent, "nothing was kept");
} finally {
  await context.close();
  await lab.stop();
  site.close();
}
process.exit(0);
