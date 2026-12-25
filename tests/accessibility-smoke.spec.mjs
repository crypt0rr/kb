import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

const representativeRoutes = [
  { path: "/", name: "home" },
  { path: "/commands/", name: "section overview" },
  { path: "/commands/unix/awk/", name: "content page" },
  { path: "/tools/techniques/kerberoasting/", name: "tool technique page" },
  { path: "/tools/networking/nmap/", name: "long page with a contents list" },
  { path: "/tags/", name: "tag index" }
];

for (const route of representativeRoutes) {
  test(`${route.name} has no automated accessibility violations`, async ({ page }) => {
    const response = await page.goto(route.path, { waitUntil: "networkidle" });

    expect(response?.ok(), `${route.path} should return a successful response`).toBeTruthy();
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await expect(page.locator("main#main-content")).toBeVisible();
    await expect(page.locator("main h1")).toHaveCount(1);

    const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
    expect(results.violations).toEqual([]);
  });
}

test("an unknown address returns the 404 page with a working search", async ({ page }) => {
  const response = await page.goto("/tools/does-not-exist/", { waitUntil: "networkidle" });

  expect(response?.status()).toBe(404);
  await expect(page.locator("main h1")).toHaveText("Page not found");
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", "noindex");
  await expect(page.locator('link[rel="canonical"]')).toHaveCount(0);
  await expect(page.locator("main a.listing-item").first()).toHaveAttribute("href", /^\/[a-z-]+\/$/);

  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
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

  const results = await new AxeBuilder({ page }).include("details.contents").withTags(["wcag2a", "wcag2aa"]).analyze();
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

  await page.locator("[data-search-open]").focus();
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
  await expect(page.locator("[data-search-open]")).toBeFocused();

  await page.locator("[data-search-open]").click();
  await page.locator('[data-search-dialog] button[aria-label="Close search"]').click();
  await expect(dialog).not.toBeVisible();
  await expect(page.locator("[data-search-open]")).toBeFocused();
});

test("search shortcut inside the open search dialog keeps the focus return target", async ({ page }) => {
  await page.goto("/", { waitUntil: "networkidle" });

  const opener = page.locator("[data-search-open]");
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

test("mobile navigation exposes its expanded state", async ({ page }) => {
  await page.setViewportSize({ width: 640, height: 800 });
  await page.goto("/", { waitUntil: "networkidle" });

  const toggle = page.locator("[data-sidebar-toggle]");
  const sidebar = page.locator("#site-sidebar");
  await expect(toggle).toBeVisible();
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect(sidebar).toHaveAttribute("aria-hidden", "true");
  await expect(sidebar).toHaveAttribute("inert", "");

  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await expect(sidebar).toHaveAttribute("aria-hidden", "false");
  await expect(sidebar).not.toHaveAttribute("inert");

  await page.mouse.click(620, 700);
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect(sidebar).toHaveAttribute("aria-hidden", "true");
  await expect(sidebar).toHaveAttribute("inert", "");
});
