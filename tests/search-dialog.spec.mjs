import { expect, test } from "@playwright/test";

// The search dialog itself: what a query finds, how results are shown and
// opened, and what happens to the URL and to a failed load.

// The results by their accessible roles; the filter selects have options as well.
function resultOptions(page, filter) {
  return page.getByRole("listbox", { name: "Search results" }).getByRole("option", filter);
}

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

test("arrow keys expose the active result while the input keeps focus", async ({ page }) => {
  await page.goto("/?q=nmap");
  const input = page.getByRole("combobox", { name: "query" });
  const options = resultOptions(page);
  await expect(options.first()).toBeVisible();
  await expect(input).toHaveAttribute("aria-expanded", "true");
  await expect(input).not.toHaveAttribute("aria-activedescendant");
  await expect(resultOptions(page, { selected: true })).toHaveCount(0);

  for (const [key, index] of [["ArrowDown", 0], ["ArrowDown", 1], ["ArrowDown", 2], ["ArrowUp", 1]]) {
    await page.keyboard.press(key);
    const active = options.nth(index);
    await expect(input).toBeFocused();
    await expect(input).toHaveAttribute("aria-activedescendant", await active.getAttribute("id"));
    await expect(active).toHaveAttribute("aria-selected", "true");
    await expect(resultOptions(page, { selected: true })).toHaveCount(1);
    // The outline is what sighted keyboard users see; the background alone is about 1.06:1.
    await expect(active).toHaveCSS("outline-style", "solid");
    await expect(active).toHaveCSS("outline-color", "rgb(53, 242, 154)");
  }

  await input.fill("");
  await expect(input).toHaveAttribute("aria-expanded", "false");
  await expect(input).not.toHaveAttribute("aria-activedescendant");
  await expect(options).toHaveCount(0);
});

test("tabbing to a result makes it the active one and arrow keys return to the input", async ({ page }) => {
  await page.goto("/?q=nmap");
  const input = page.locator("[data-search-input]");
  const options = resultOptions(page);
  await expect(options.first()).toBeVisible();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");

  await page.locator("[data-search-tag]").focus();
  await page.keyboard.press("Tab");
  await expect(options.first()).toBeFocused();
  await expect(options.first()).toHaveAttribute("aria-selected", "true");
  await expect(resultOptions(page, { selected: true })).toHaveCount(1);

  await page.keyboard.press("ArrowDown");
  await expect(input).toBeFocused();
  await expect(options.nth(1)).toHaveAttribute("aria-selected", "true");
});

test("only the status line is a live region", async ({ page }) => {
  await page.goto("/?q=nmap");
  const dialog = page.locator("[data-search-dialog]");
  await expect(resultOptions(page).first()).toBeVisible();
  const liveRegions = dialog.locator("[aria-live], [role='status'], [role='alert'], [role='log'], output");
  await expect(liveRegions).toHaveCount(1);
  await expect(liveRegions).toHaveText(/^showing 12 of \d+ results$/);
});

test("Enter opens the first result without an arrow key", async ({ page }) => {
  await page.goto("/");
  await page.locator("body").press("/");
  await page.locator("[data-search-input]").fill("awk");
  const first = resultOptions(page).first();
  await expect(first).toBeVisible();
  const href = await first.getAttribute("href");
  await page.keyboard.press("Enter");
  await page.waitForURL((url) => url.pathname === href);
});

test("a search that is still running cannot show results for a changed query", async ({ context, page }) => {
  // Hold the page data of the first search until the query has changed.
  let release;
  const changed = new Promise((resolve) => (release = resolve));
  await context.route("**/pagefind/fragment/**", async (route) => {
    await changed;
    await route.continue();
  });
  await page.goto("/", { waitUntil: "networkidle" });
  await page.locator("[data-search-open]").click();
  const input = page.locator("[data-search-input]");
  const options = resultOptions(page);
  const held = page.waitForRequest("**/pagefind/fragment/**");
  await input.fill("awk");
  await held;

  // With the clock stopped the new search does not start, so anything that
  // shows up belongs to the old one.
  await page.clock.install();
  await page.clock.pauseAt(Date.now() + 60_000);
  await input.fill("hashcat");
  release();
  await page.waitForTimeout(1_000);
  await expect(options).toHaveCount(0);

  await context.unroute("**/pagefind/fragment/**");
  await page.clock.resume();
  await expect(options.first()).toHaveAttribute("href", "/tools/hash-cracking/hashcat/");
});

for (const [name, selector, value, event] of [
  ["query", "[data-search-input]", "hashcat", "input"],
  ["filter", "[data-search-section]", "commands", "change"]
]) {
  test(`changing the ${name} drops the shown results at once`, async ({ page }) => {
    await page.goto("/?q=awk");
    await expect(resultOptions(page).first()).toBeVisible();
    const left = await page.locator(selector).evaluate(
      (element, change) => {
        element.value = change.value;
        element.dispatchEvent(new Event(change.event, { bubbles: true }));
        return document.querySelectorAll("[data-search-results] a").length;
      },
      { value, event }
    );
    expect(left).toBe(0);
    await expect(resultOptions(page).first()).toBeVisible();
  });
}
