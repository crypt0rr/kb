import { expect, test } from "@playwright/test";

// The search dialog itself: what a query finds, how results are shown and
// opened, and what happens to the URL and to a failed load.

test("a query that only a page description contains finds the page", async ({ page }) => {
  await page.goto("/?q=arp+poisoning");
  const results = page.locator("[data-search-results] a");
  await expect(results.first()).toHaveAttribute("href", "/tools/windows/cain/");
  await expect(results.first().locator("p")).toContainText("ARP poisoning");
});

test("Pagefind indexes every page in search.json and nothing else", async ({ request }) => {
  const pages = await (await request.get("/search.json")).json();
  const entry = await (await request.get("/pagefind/pagefind-entry.json")).json();
  expect(entry.languages.en.page_count).toBe(pages.length);
  // Tag pages show a description too, but have no page to index.
  expect(await (await request.get("/tags/")).text()).not.toContain("data-pagefind-body");
});

test("an excerpt does not repeat a description that the body already contains", async ({ page }) => {
  await page.goto("/?q=quickly+mapping+organization");
  const excerpt = page.locator('[data-search-results] a[href="/tools/framework/projectdiscovery/asnmap/"] p');
  await expect(excerpt).toBeVisible();
  expect((await excerpt.innerText()).split("quickly mapping organization network ranges")).toHaveLength(2);
});

test("excerpts show placeholders as text, not as HTML entities", async ({ page }) => {
  await page.goto("/?q=smbclient");
  const results = page.locator("[data-search-results]");
  await expect(results).toContainText("//<target-ip>");
  await expect(results).not.toContainText("&lt;");
  await expect(results).not.toContainText("&gt;");
});

for (const { name, path, open } of [
  { name: "a query link", path: "/?q=nmap", open: async () => {} },
  { name: "the search button", path: "/", open: (page) => page.locator("[data-search-open]").click() },
  { name: "the shortcut", path: "/", open: (page) => page.locator("body").press("/") }
]) {
  test(`${name} reports a failed Pagefind load and can recover`, async ({ context, page }) => {
    const pageErrors = [];
    page.on("pageerror", (error) => pageErrors.push(error.message));
    await context.route("**/pagefind/pagefind.js*", (route) => route.abort());

    await page.goto(path, { waitUntil: "networkidle" });
    await open(page);
    const dialog = page.locator("[data-search-dialog]");
    const status = dialog.locator(".search-status");
    await expect(dialog).toBeVisible();
    await expect(status).toHaveText("search unavailable");

    // Opening again tries again, also without a query.
    await page.keyboard.press("Escape");
    await page.locator("[data-search-open]").click();
    await expect(status).toHaveText("search unavailable");
    expect(pageErrors).toEqual([]);

    await context.unroute("**/pagefind/pagefind.js*");
    await page.keyboard.press("Escape");
    await page.locator("[data-search-open]").click();
    await expect(dialog).not.toContainText("search unavailable");
    await page.locator("[data-search-input]").fill("awk");
    await expect(dialog.locator(".search-results a").first()).toBeVisible();
    expect(pageErrors).toEqual([]);
  });
}

test("search recovers after the Pagefind index failed to load", async ({ context, page }) => {
  await context.route("**/pagefind/pagefind-entry.json*", (route) => route.abort());
  await page.goto("/?q=nmap");
  const dialog = page.locator("[data-search-dialog]");
  await expect(dialog.locator(".search-status")).toHaveText("search unavailable");

  await context.unroute("**/pagefind/pagefind-entry.json*");
  await page.locator("[data-search-input]").fill("awk");
  await expect(dialog.locator(".search-results a").first()).toBeVisible();
});
