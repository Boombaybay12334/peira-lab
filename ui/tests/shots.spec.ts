// Pictures of the main screens in both themes, for looking at. Run: SHOTS=1 npx playwright test shots
import { test, type Page } from "@playwright/test";

const SCREENS: [string, string][] = [
  ["home", "/"],
  ["trail", "/t/deep-learning"],
  ["reader", "/read/d_1234567890?page=281"],
  ["bench", "/b/descent"],
  ["tray", "/tray"],
  ["settings", "/settings"],
  ["library", "/library"],
  ["benches", "/benches"],
];

async function shoot(page: Page, name: string) {
  await page.waitForTimeout(900);
  await page.screenshot({ path: `shots/${name}.png` });
}

test.skip(!process.env.SHOTS, "set SHOTS=1 to take pictures");

for (const theme of ["dusk", "day"]) {
  test(`pictures, ${theme}`, async ({ page }) => {
    await page.request.post("/api/_reset", { data: {} });
    await page.addInitScript((t) => { if (window.origin !== "null") localStorage.setItem("peira.theme", t); }, theme);
    const settings = await (await page.request.get("/api/settings")).json();
    await page.request.put("/api/settings", { data: { ...settings, theme } });
    for (const [name, url] of SCREENS) {
      await page.goto(url);
      if (name === "reader") await page.locator('[data-page="281"] canvas').waitFor();
      if (name === "bench") {
        await page.locator(".cm-content").waitFor();
        await page.frameLocator("iframe").locator("svg circle").first().waitFor();
        await page.locator(".page-node img").waitFor();
      }
      await shoot(page, `${name}-${theme}`);
    }
    await page.goto("/t/deep-learning");
    await page.getByRole("button", { name: /Open: You kept page 281/ }).click();
    await shoot(page, `panel-${theme}`);
    await page.goto("/");
    await page.getByRole("button", { name: "Carry on" }).waitFor();
    await page.keyboard.press("/");
    await page.getByRole("combobox").fill("loss");
    await shoot(page, `search-${theme}`);
    await page.request.post("/api/_ask", { data: {} });
    await page.goto("/");
    await shoot(page, `ask-${theme}`);
    await page.setViewportSize({ width: 400, height: 800 });
    await page.request.post("/api/_reset", { data: {} });
    await page.request.put("/api/settings", { data: { ...settings, theme } });
    for (const [name, url] of SCREENS.slice(0, 5)) {
      await page.goto(url);
      await shoot(page, `narrow-${name}-${theme}`);
    }
    await page.setViewportSize({ width: 1360, height: 900 });
    await page.request.post("/api/_reset", { data: { empty: true } });
    await page.goto("/");
    await shoot(page, `first-${theme}`);
  });
}

test("pictures, 4K", async ({ page }) => {
  await page.setViewportSize({ width: 3840, height: 2160 });
  await page.request.post("/api/_reset", { data: {} });
  await page.goto("/t/deep-learning");
  await shoot(page, "4k-trail");
});
