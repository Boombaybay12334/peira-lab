import { expect, test, type Page } from "@playwright/test";

const errors: string[] = [];
function watch(page: Page) {
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
}
const log = async (page: Page) => (await (await page.request.get("/api/_log")).json()) as { method: string; path: string; body: Record<string, unknown> }[];

test.beforeEach(async ({ page }) => {
  errors.length = 0;
  watch(page);
  await page.request.post("/api/_reset", { data: {} });
});
test.afterEach(() => expect(errors).toEqual([]));

test("home, trail and caption", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1, name: "Dive into Deep Learning" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Carry on" })).toBeEnabled();
  await page.getByRole("link", { name: "See the whole trail" }).click();
  await expect(page.getByText("When the step is too large").first()).toBeVisible();
  await expect(page.getByText("Broke, then fixed")).toBeVisible();
  await expect(page.getByText("added by claude")).toBeVisible();
  await page.getByRole("button", { name: /Open: You kept page 281/ }).click();
  const box = page.getByLabel("Caption, if you like");
  await box.fill("The step matters.");
  await box.blur();
  await expect(page.getByText("Saved", { exact: true })).toBeVisible();
  expect((await log(page)).find((l) => l.method === "PATCH")?.body).toEqual({ caption: "The step matters." });
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByText("The step matters.")).toBeVisible();

  await page.getByRole("button", { name: "Make a PEIRA draft" }).click();
  await expect(page.getByText("exports/deep-learning.md")).toBeVisible();
});

test("delete waits, and undo keeps the moment", async ({ page }) => {
  await page.goto("/t/deep-learning");
  await page.getByRole("button", { name: /Open: You wrote a line/ }).click();
  await page.getByRole("button", { name: "Delete" }).click();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByText("whole argument of this chapter")).toBeVisible();
  expect((await log(page)).some((l) => l.method === "DELETE")).toBe(false);
});

test("search", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Carry on" })).toBeVisible();
  await page.keyboard.press("Control+k");
  await page.getByRole("combobox").fill("minibatch");
  await expect(page.locator(".hits mark").first()).toHaveText(/minibatch/i);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/(t|read)\//);
});

test("reader keeps a page with one key", async ({ page }) => {
  await page.goto("/read/d_1234567890?page=281");
  await expect(page.locator('[data-page="281"] canvas')).toBeVisible();
  await expect(page.locator('[data-page="281"] .textLayer span').first()).toBeAttached();
  await page.keyboard.press("k");
  await expect(page.getByText("Kept, page 281")).toBeVisible();
  await expect(page.getByRole("button", { name: "Kept, page 276. Go there" })).toBeVisible();
  await page.getByRole("button", { name: "Put beside code" }).click();
  await page.getByRole("button", { name: "A new bench" }).click();
  await expect(page).toHaveURL(/\/b\//);
  await expect(page.locator(".cm-editor")).toBeVisible();
});

test("tray accept", async ({ page }) => {
  await page.goto("/tray");
  await page.getByRole("button", { name: "It's page 281 of Dive into Deep Learning" }).click();
  await expect(page.getByText("Placed on page 281")).toBeVisible();
  await expect(page.locator(".tray-item")).toHaveCount(2);
});

test("bench runs a cell, saves, and isolates instruments", async ({ page }) => {
  await page.goto("/b/descent");
  await page.locator(".cm-content").click();
  await page.keyboard.press("Shift+Enter");
  await expect(page.locator(".cell-output pre")).toContainText("4 1.311");
  await expect(page.getByAltText("Figure 1 from this cell")).toBeVisible();
  const frame = page.frameLocator('iframe[title="Instrument training-view"]');
  await expect(frame.getByText("It overshoots, then settles.")).toBeVisible();
  await frame.locator("input").fill("1.05");
  await expect(frame.getByText("It diverges.")).toBeVisible();
  await expect.poll(async () => JSON.stringify((await log(page)).filter((l) => l.method === "PUT").at(-1)?.body ?? {})).toContain('"lr":1.05');

  // No network from inside the frame.
  const inner = page.frames().find((f) => f.parentFrame() && f.url() === "about:srcdoc")!;
  const before = errors.length;
  const reached = await inner.evaluate(() => fetch("http://127.0.0.1:4790/api/state", { mode: "no-cors" }).then(() => true, () => false));
  expect(reached).toBe(false);
  errors.length = before; // the refusal itself is logged
});

test("an agent asks and nothing is chosen for the reader", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Carry on" })).toBeVisible();
  await page.request.post("/api/_ask", { data: {} });
  await expect(page.getByText("asks to run this code")).toBeVisible();
  await expect(page.getByLabel("Exactly what would happen")).toContainText("print(w)");
  expect(await page.evaluate(() => document.activeElement?.tagName)).toBe("BODY");
  await page.getByRole("button", { name: "No", exact: true }).click();
  await expect(page.getByText("asks to run this code")).toBeHidden();
  expect((await log(page)).find((l) => l.path === "/api/asks/a_1")?.body).toEqual({ allow: false });
});

test("theme and first run", async ({ page }) => {
  await page.goto("/settings");
  await page.getByRole("button", { name: "Day", exact: true }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "day");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "day");
  await page.request.post("/api/_reset", { data: { empty: true } });
  await page.goto("/");
  await expect(page.getByRole("link", { name: "Add books" })).toBeVisible();
});
