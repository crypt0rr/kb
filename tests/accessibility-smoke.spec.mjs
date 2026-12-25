import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

const representativeRoutes = [
  { path: "/", name: "home" },
  { path: "/commands/", name: "section overview" },
  { path: "/commands/unix/awk/", name: "content page" },
  { path: "/tools/techniques/kerberoasting/", name: "tool technique page" },
  { path: "/tools/networking/nmap/", name: "long page with a contents list" },
  { path: "/tags/", name: "tag index" },
  { path: "/stuff/cheatsheets/exchange-versions/", name: "page with wide tables" }
];
const wcagTags = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"];

for (const route of representativeRoutes) {
  for (const width of [1280, 375]) {
    test(`${route.name} has no automated accessibility violations at ${width} px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      const response = await page.goto(route.path, { waitUntil: "networkidle" });

      expect(response?.ok(), `${route.path} should return a successful response`).toBeTruthy();
      await expect(page.locator("html")).toHaveAttribute("lang", "en");
      await expect(page.locator("main#main-content")).toBeVisible();
      await expect(page.locator("main h1")).toHaveCount(1);

      const results = await new AxeBuilder({ page }).withTags(wcagTags).analyze();
      expect(results.violations).toEqual([]);
    });
  }
}

test("an unknown address returns the 404 page with a working search", async ({ page }) => {
  const response = await page.goto("/tools/does-not-exist/", { waitUntil: "networkidle" });

  expect(response?.status()).toBe(404);
  await expect(page.locator("main h1")).toHaveText("Page not found");
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", "noindex");
  await expect(page.locator('link[rel="canonical"]')).toHaveCount(0);
  await expect(page.locator("main a.listing-item").first()).toHaveAttribute("href", /^\/[a-z-]+\/$/);

  const results = await new AxeBuilder({ page }).withTags(wcagTags).analyze();
  expect(results.violations).toEqual([]);

  await page.locator("main").getByRole("button", { name: /search notes/i }).click();
  await expect(page.locator("[data-search-dialog]")).toHaveJSProperty("open", true);
});

test("the contents list of a long page jumps to a heading below the top bar", async ({ page }) => {
  await page.goto("/tools/networking/nmap/", { waitUntil: "networkidle" });

  const contents = page.locator("details.contents");
  const link = contents.getByRole("link").last();
  await expect(link).toBeHidden();

  await contents.locator("summary").focus();
  await page.keyboard.press("Enter");
  await expect(link).toBeVisible();

  const results = await new AxeBuilder({ page }).include("details.contents").withTags(wcagTags).analyze();
  expect(results.violations).toEqual([]);

  const hrefs = await contents.getByRole("link").evaluateAll((links) => links.map((item) => item.getAttribute("href")));
  const target = page.locator(hrefs[Math.floor(hrefs.length / 2)]);
  await contents.getByRole("link").nth(Math.floor(hrefs.length / 2)).click();
  await expect(target).toBeInViewport();
  const topBar = await page.locator(".topbar").boundingBox();
  expect((await target.boundingBox()).y).toBeGreaterThanOrEqual(topBar.y + topBar.height);
});

test("keyboard users can skip to content and operate search", async ({ page }) => {
  await page.goto("/", { waitUntil: "networkidle" });

  await page.keyboard.press("Tab");
  await expect(page.locator(".skip-link")).toBeFocused();
  await expect(page.locator(".skip-link")).toBeVisible();

  await page.locator(".sidebar [data-search-open]").focus();
  await page.keyboard.press("/");
  const dialog = page.locator("[data-search-dialog]");
  await expect(dialog).toBeVisible();
  const searchInput = page.locator("[data-search-input]");
  await expect(searchInput).toBeFocused();
  await expect(searchInput).toHaveCSS("outline-style", "solid");

  const dialogResults = await new AxeBuilder({ page }).include("[data-search-dialog]").analyze();
  expect(dialogResults.violations).toEqual([]);

  await searchInput.fill("awk");
  await expect(dialog.locator(".search-results a").first()).toBeVisible();

  await page.keyboard.press("Escape");
  await expect(dialog).not.toBeVisible();
  await expect(page.locator(".sidebar [data-search-open]")).toBeFocused();

  await page.locator(".sidebar [data-search-open]").click();
  await page.locator('[data-search-dialog] button[aria-label="Close search"]').click();
  await expect(dialog).not.toBeVisible();
  await expect(page.locator(".sidebar [data-search-open]")).toBeFocused();
});

test("search shortcut inside the open search dialog keeps the focus return target", async ({ page }) => {
  await page.goto("/", { waitUntil: "networkidle" });

  const opener = page.locator(".sidebar [data-search-open]");
  const dialog = page.locator("[data-search-dialog]");
  const searchInput = page.locator("[data-search-input]");

  await opener.click();
  await expect(dialog).toBeVisible();
  await expect(searchInput).toBeFocused();

  await searchInput.press("/");
  await expect(searchInput).toHaveValue("/");
  await expect(searchInput).toBeFocused();
  await searchInput.fill("");

  const sectionSelect = page.locator("[data-search-section]");
  await sectionSelect.focus();
  await expect(sectionSelect).toBeFocused();
  await page.keyboard.press("/");
  // Chromium restores focus to the opener on its own when a modal dialog closes, so this
  // assertion (not the final opener check) is what catches the shortcut firing from a select.
  await expect(sectionSelect).toBeFocused();

  const closeButton = dialog.locator('button[aria-label="Close search"]');
  await closeButton.focus();
  await page.keyboard.press("/");
  await expect(dialog).toBeVisible();
  await expect(searchInput).toBeFocused();
  await expect(searchInput).toHaveValue("");

  await page.keyboard.press("Escape");
  await expect(dialog).not.toBeVisible();
  await expect(opener).toBeFocused();
});

test("mobile navigation exposes its expanded state and keeps the keyboard in the menu", async ({ page }) => {
  await page.setViewportSize({ width: 640, height: 800 });
  await page.goto("/", { waitUntil: "networkidle" });

  const toggle = page.locator("[data-sidebar-toggle]");
  const sidebar = page.locator("#site-sidebar");
  const expectOpen = async (open) => {
    await expect(toggle).toHaveAttribute("aria-expanded", String(open));
    await expect(sidebar).toHaveAttribute("aria-hidden", String(!open));
    await expect(sidebar).toHaveJSProperty("inert", !open);
    await expect(page.locator(".main-column")).toHaveJSProperty("inert", open);
  };
  await expect(toggle).toBeVisible();
  await expectOpen(false);

  await toggle.click();
  await expectOpen(true);
  await expect(sidebar.locator(".brand")).toBeFocused();
  for (let step = 0; step < 5; step += 1) {
    await page.keyboard.press("Tab");
    await expect(sidebar.locator(":focus")).toBeVisible();
  }
  const results = await new AxeBuilder({ page }).withTags(wcagTags).analyze();
  expect(results.violations).toEqual([]);

  await page.keyboard.press("Escape");
  await expectOpen(false);
  await expect(toggle).toBeFocused();

  // The toggle is the only control before the menu, and also closes it.
  await page.keyboard.press("Enter");
  await expectOpen(true);
  await page.keyboard.press("Shift+Tab");
  await expect(toggle).toBeFocused();
  await page.keyboard.press("Enter");
  await expectOpen(false);

  await toggle.click();
  await expectOpen(true);
  await page.mouse.click(620, 700);
  await expectOpen(false);
  await expect(toggle).toBeFocused();

  // Without the menu the main column is usable again, also after a resize.
  await toggle.click();
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(sidebar).toHaveJSProperty("inert", false);
  await expect(page.locator(".main-column")).toHaveJSProperty("inert", false);
});

test("the menu opens with the focus on the current page, also on a very low screen", async ({ page }) => {
  // A window of 1280x1024 at 400% zoom.
  await page.setViewportSize({ width: 320, height: 256 });
  await page.goto("/tools/other/zsh/", { waitUntil: "networkidle" });
  const toggle = page.locator("[data-sidebar-toggle]");
  const sidebar = page.locator("#site-sidebar");
  const entry = sidebar.locator('[aria-current="page"]');

  await toggle.press("Enter");
  await expect(entry).toBeFocused();
  await expect(entry).toBeInViewport({ ratio: 1 });
  await page.keyboard.press("Tab");
  await expect(entry).not.toBeFocused();
  await expect(sidebar.locator(":focus")).toBeInViewport({ ratio: 1 });

  // The logo takes over when the reader closed the group that the entry is in.
  await page.keyboard.press("Escape");
  await sidebar.locator("details[open]").first().evaluate((group) => (group.open = false));
  await toggle.press("Enter");
  await expect(sidebar.locator(".brand")).toBeFocused();
  await expect(sidebar.locator(".brand")).toBeInViewport({ ratio: 1 });
});

test("a phone can search from the top bar and from the menu", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto("/commands/unix/awk/", { waitUntil: "networkidle" });
  const dialog = page.locator("[data-search-dialog]");
  const button = page.locator(".topbar").getByRole("button", { name: "Search notes" });

  await button.click();
  await expect(page.locator("[data-search-input]")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(dialog).not.toBeVisible();
  await expect(button).toBeFocused();

  // Escape in a search that was opened from the menu leaves the menu open.
  await page.locator("[data-sidebar-toggle]").click();
  const menuButton = page.locator(".sidebar [data-search-open]");
  await menuButton.click();
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).not.toBeVisible();
  await expect(menuButton).toBeFocused();
  await expect(page.locator("[data-sidebar-toggle]")).toHaveAttribute("aria-expanded", "true");
});
