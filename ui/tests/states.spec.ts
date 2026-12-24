import { expect, test } from "@playwright/test";

test.beforeEach(async ({ page }) => void (await page.request.post("/api/_reset", { data: {} })));

test("says so when the engine is not there, and recovers", async ({ page }) => {
  await page.route("**/api/**", (r) => r.abort());
  await page.goto("/");
  await expect(page.getByRole("alert")).toContainText("peira start");
  if (process.env.SHOTS) await page.screenshot({ path: "shots/offline.png" });
  await page.unroute("**/api/**");
  await expect(page.getByRole("alert")).toBeHidden({ timeout: 10_000 });
  await expect(page.getByRole("button", { name: "Carry on" })).toBeVisible();
});

test("usable at 400px without sideways scrolling", async ({ page }) => {
  await page.setViewportSize({ width: 400, height: 800 });
  for (const url of ["/", "/t/deep-learning", "/tray", "/library", "/benches", "/settings", "/search?q=loss"]) {
    await page.goto(url);
    await page.waitForTimeout(400);
    expect(await page.evaluate(() => document.documentElement.scrollWidth), url).toBeLessThanOrEqual(400);
  }
});
