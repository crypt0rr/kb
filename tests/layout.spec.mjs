import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

// How pages fit the screen: scrolling code blocks, pages that are no wider than a
// phone, the menu, and pages on paper.

const phone = { width: 375, height: 800 };
const desktop = { width: 1280, height: 800 };

// Scrolls every code block fully to the right and reports what its buttons do.
function scrollBlocks(page) {
  return page.locator(".prose pre").evaluateAll((blocks) =>
    blocks.map((block) => {
      const code = block.querySelector("code");
      const buttons = [...(block.closest(".code-block") ?? block).querySelectorAll(".copy-code")];
      const lefts = () => buttons.map((button) => button.getBoundingClientRect().left);
      block.scrollLeft = 0;
      const before = lefts();
      block.scrollLeft = block.scrollWidth;

      const text = document.createRange();
      text.selectNodeContents(code);
      const covered = buttons.some((button) => {
        const box = button.getBoundingClientRect();
        return [...text.getClientRects()].some(
          (line) => line.right > box.left && line.left < box.right && line.bottom > box.top && line.top < box.bottom
        );
      });
      return {
        text: code.textContent.slice(0, 40),
        buttons: buttons.length,
        moved: lefts().some((left, index) => left !== before[index]),
        covered
      };
    })
  );
}

test("the copy button stays in its corner and clear of a scrolled command", async ({ page }) => {
  await page.setViewportSize(phone);
  await page.goto("/tools/techniques/kerberoasting/", { waitUntil: "networkidle" });

  const blocks = await scrollBlocks(page);
  expect(blocks.length).toBeGreaterThan(0);
  expect(blocks.filter((block) => !block.buttons || block.moved || block.covered)).toEqual([]);
  await expect(page.locator(".copy-code").first()).toHaveCSS("user-select", "none");
});

for (const [name, path] of [
  ["code blocks", "/commands/unix/awk/"],
  ["tables", "/stuff/cheatsheets/exchange-versions/"]
]) {
  test(`only ${name} that scroll are tab stops, also after a resize`, async ({ page }) => {
    const stops = () =>
      page.locator(".prose pre, .table-scroll").evaluateAll((blocks) =>
        blocks.map((block) => ({
          scrolls: block.scrollWidth > block.clientWidth,
          focusable: block.tabIndex === 0
        }))
      );
    const mismatches = async () => (await stops()).filter((block) => block.scrolls !== block.focusable);

    await page.setViewportSize(phone);
    await page.goto(path, { waitUntil: "networkidle" });
    await expect.poll(mismatches).toEqual([]);
    const onPhone = (await stops()).filter((block) => block.focusable).length;
    expect(onPhone).toBeGreaterThan(0);
    const results = await new AxeBuilder({ page }).withRules(["scrollable-region-focusable"]).analyze();
    expect(results.violations).toEqual([]);

    await page.setViewportSize(desktop);
    await expect.poll(async () => (await stops()).filter((block) => block.focusable).length).toBeLessThan(onPhone);
    await expect.poll(mismatches).toEqual([]);
  });
}

test("the script does not move the content of a page", async ({ browser, page }) => {
  const tops = (target) =>
    target.locator(".prose > :is(h2, h3, p)").evaluateAll((items) => items.map((item) => item.getBoundingClientRect().top));
  const context = await browser.newContext({ javaScriptEnabled: false, viewport: phone });
  const plain = await context.newPage();
  await page.setViewportSize(phone);

  for (const target of [plain, page]) await target.goto("/commands/unix/awk/", { waitUntil: "networkidle" });
  await expect(page.locator(".copy-code").first()).toBeVisible();
  expect(await tops(page)).toEqual(await tops(plain));
  await context.close();
});

for (const [cause, path] of [
  ["a long one-word title", "/tools/m365/aadinternals/AADIntReconAsOutsider/"],
  ["a long word in running text", "/commands/windows/regedit/"],
  ["a long URL", "/tools/networking/nbtscan/"],
  ["long inline code", "/tools/windows/powercat/"],
  ["a long file name", "/tools/framework/bloodhound/"],
  ["a video", "/tools/other/termtyper/"]
]) {
  test(`a page with ${cause} does not scroll sideways on a phone`, async ({ page }) => {
    for (const width of [375, 320]) {
      await page.setViewportSize({ width, height: 800 });
      await page.goto(path);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth
      );
      expect(overflow, `at ${width} px`).toBe(0);
    }
  });
}

test("a long one-word title stays on one line when the column has room", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 800 });
  await page.goto("/tools/windows/domainpasswordspray/");
  const lines = await page.locator("h1").evaluate((title) => {
    const text = document.createRange();
    text.selectNodeContents(title);
    return text.getClientRects().length;
  });
  expect(lines).toBe(1);
});

test("table cells and code keep their words in one piece on a phone", async ({ page }) => {
  await page.setViewportSize(phone);
  await page.goto("/tools/other/termtyper/");
  for (const selector of [".prose td", ".prose pre code"]) {
    await expect(page.locator(selector).first()).toHaveCSS("overflow-wrap", "normal");
  }
});

for (const { path, current, value } of [
  { path: "/tools/other/zsh/", current: "/tools/other/zsh/", value: "page" },
  // The menu does not go this deep, so it marks the parent.
  { path: "/tools/framework/netexec/nxc-smb/", current: "/tools/framework/netexec/", value: "true" }
]) {
  test(`the menu opens at the entry for ${path}`, async ({ page }) => {
    await page.setViewportSize(desktop);
    await page.goto(path, { waitUntil: "networkidle" });

    const entry = page.locator(".sidebar [aria-current]");
    await expect(entry).toHaveCount(1);
    await expect(entry).toHaveAttribute("aria-current", value);
    await expect(entry).toHaveAttribute("href", current);

    // Below the logo and search, which stay in view, and above the edge of the screen.
    const box = await entry.boundingBox();
    const top = await page.locator(".sidebar-top").boundingBox();
    expect(top.y).toBe(0);
    expect(box.y).toBeGreaterThan(top.height);
    expect(box.y + box.height).toBeLessThan(desktop.height);
    expect(await page.evaluate(() => window.scrollY)).toBe(0);

    // Moving back through the menu never hides the focused link behind the search
    // button. After some steps the menu scrolls, so check every step.
    await entry.focus();
    for (let step = 1; step <= 15; step += 1) {
      await page.keyboard.press("Shift+Tab");
      const focused = await page.locator(":focus").boundingBox();
      expect(focused.y, `after ${step} steps`).toBeGreaterThanOrEqual(top.height);
    }
  });
}

for (const [name, path] of [
  // This page has a contents list and commands with a long unbroken string.
  ["commands", "/commands/windows/powershell/"],
  ["tables", "/stuff/cheatsheets/exchange-versions/"],
  // One of the tables here has a long unbroken string.
  ["tables with a long word", "/tools/networking/wireshark/"]
]) {
  test(`a printed page shows whole ${name} as dark text on white`, async ({ page }) => {
    // The width of A4 with the default margins of Chromium.
    await page.setViewportSize({ width: 718, height: 1000 });
    await page.emulateMedia({ media: "print" });
    await page.goto(path, { waitUntil: "networkidle" });
    const cutOff = await page.locator(".prose pre, .table-scroll").evaluateAll(
      (blocks) => blocks.filter((block) => block.scrollWidth > block.clientWidth).length
    );
    expect(cutOff).toBe(0);
    for (const selector of [".sidebar", ".topbar", ".skip-link", ".contents", ".page-nav", ".related-pages"]) {
      await expect(page.locator(selector)).toBeHidden();
    }
    await expect(page.getByRole("button")).toHaveCount(0);

    // Code tokens, links and table headers have to stay readable without their dark background.
    const results = await new AxeBuilder({ page }).withRules(["color-contrast"]).analyze();
    expect(results.violations).toEqual([]);
    await expect(page.locator("body")).toHaveCSS("background-image", "none");
    await expect(page.locator("html")).toHaveCSS("background-color", "rgb(255, 255, 255)");
  });
}
