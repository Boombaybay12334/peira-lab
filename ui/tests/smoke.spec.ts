import { expect, test, type Page } from "@playwright/test";

const errors: string[] = [];
function watch(page: Page) {
  // Nothing may leave the laptop.
  page.on("request", (r) => !/^(http:\/\/127\.0\.0\.1:4790\/|data:|blob:|about:)/.test(r.url()) && errors.push(`outside request: ${r.url()}`));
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
  await expect(page.locator(".moment .caption", { hasText: "The step matters." })).toBeVisible();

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

test("contents, find, night page and just the page", async ({ page }) => {
  await page.goto("/read/d_1234567890?page=281");
  await expect(page.locator('[data-page="281"] canvas')).toBeVisible();
  await page.keyboard.press("Control+f");
  await page.keyboard.type("the");
  await expect(page.locator(".reader-side li").first()).toBeVisible();
  await expect(page.locator(".textLayer b").first()).toBeAttached();
  await page.keyboard.press("Escape");
  await expect(page.locator(".reader-side")).toHaveCount(0);
  await page.locator(".pages").focus();
  await page.keyboard.press("n");
  await expect(page.locator(".reader.night")).toBeVisible();
  await page.keyboard.press("n");
  await page.keyboard.press("f");
  await expect(page.locator(".rail")).toBeHidden();
  await page.keyboard.press("Escape");
  await expect(page.locator(".rail")).toBeVisible();
});

test("a trail can lie on other ground, and show only some of it", async ({ page }) => {
  await page.goto("/t/deep-learning");
  await page.getByText("Change", { exact: true }).click();
  await page.getByRole("button", { name: "Shale" }).click();
  await expect.poll(async () => (await log(page)).find((l) => l.method === "PATCH")?.body).toEqual({ ground: 5 });
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Code", exact: true }).click();
  await expect(page.locator(".moment-kept")).toHaveCount(0);
  await expect(page.getByText("Broke, then fixed")).toBeVisible();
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
  const inner = page.frames().find((f) => f.parentFrame() && f.url().endsWith("/instrument-frame.html"))!;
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
  // It only listens after a moment, so a click meant for something else can't allow it.
  await expect(page.getByRole("button", { name: "Allow once" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Allow once" })).toBeEnabled();
  await page.getByRole("button", { name: "No", exact: true }).click();
  await expect(page.getByText("asks to run this code")).toBeHidden();
  expect((await log(page)).find((l) => l.path === "/api/asks/a_1")?.body).toEqual({ allow: false });
});

test("theme and first run", async ({ page }) => {
  await page.goto("/settings");
  await page.locator(".rail-theme").click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "day");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "day");
  await page.request.post("/api/_reset", { data: { empty: true } });
  await page.goto("/");
  await expect(page.getByRole("link", { name: "Add books" })).toBeVisible();
});

test("bench by hand: move, add, connect, remove, undo, restore", async ({ page }) => {
  await page.goto("/b/descent");
  const note = page.locator('[data-node="note"]');
  const before = (await note.boundingBox())!;
  await page.mouse.move(before.x + 60, before.y + 14);
  await page.mouse.down();
  await page.mouse.move(before.x + 160, before.y + 64, { steps: 5 });
  await page.mouse.up();
  expect((await note.boundingBox())!.x).toBeGreaterThan(before.x + 80);
  await note.focus();
  await page.keyboard.press("ArrowRight");

  await page.getByRole("button", { name: "Add", exact: true }).click();
  await page.getByRole("button", { name: "Note", exact: true }).click();
  await page.getByLabel("Note text").fill("A new thought");
  await page.getByLabel("Note text").blur();
  await note.getByRole("button", { name: "Connect to another" }).click();
  await page.locator('[data-node="cell"] .node-head').click();
  await expect(page.locator(".edges path")).toHaveCount(2);

  await note.focus();
  await page.keyboard.press("Delete");
  await expect(note).toHaveCount(0);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(note).toHaveCount(1);
  await expect(page.getByText("Saved", { exact: true })).toBeVisible();
  const saved = JSON.stringify((await log(page)).filter((l) => l.method === "PUT").at(-1)?.body);
  expect(saved).toContain("A new thought");

  await page.getByRole("button", { name: "Earlier copies" }).click();
  await page.getByRole("button", { name: "Restore" }).click();
  await expect(page.getByText("A new thought")).toHaveCount(0);
});

test("a captions file dropped on a moment goes to the captions", async ({ page }) => {
  await page.goto("/t/linear-algebra");
  const moment = page.locator(".moment-watched").first();
  await expect(moment).toBeVisible();
  const files = await page.evaluateHandle(() => {
    const data = new DataTransfer();
    data.items.add(new File(["WEBVTT"], "lecture.vtt"));
    return data;
  });
  await moment.dispatchEvent("drop", { dataTransfer: files });
  await expect(page.getByText("Captions read: 214 lines, 2 moments matched")).toBeVisible();
  expect((await log(page)).map((l) => l.path)).toEqual(["/api/trails/linear-algebra/captions"]);
});
