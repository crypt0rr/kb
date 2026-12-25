import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createContentHealthReport, renderMarkdown, renderSummary } from "../scripts/content-health.mjs";
import { countPlaceholderAlts, isPlaceholderAlt } from "../src/lib/image-alt.mjs";

test("recognizes alternative text that says nothing about the image", () => {
  for (const alt of ["", " ", "Example", "example 2", "Screenshots", "screen shot", "an image", "./poc.png", "2025-03", "Banner"]) {
    assert.equal(isPlaceholderAlt(alt), true, alt);
  }
  for (const alt of ["Example of a NetExec run", "Menu Bar Layout", "Ice Bar", "#4e9a06", "Report overview 2"]) {
    assert.equal(isPlaceholderAlt(alt), false, alt);
  }
});

test("counts images in Markdown but not in code", () => {
  const body = [
    "![Example](a.png) and ![A list of open ports](b.png)",
    "",
    "| Shot |",
    "| --- |",
    "| ![example](c.png) |",
    "",
    "[![](d.png)](https://example.com)",
    "",
    "`![Example](e.png)`",
    "",
    "```plain",
    "![Example](f.png)",
    "```"
  ].join("\n");
  assert.equal(countPlaceholderAlts(body), 3);
  assert.equal(countPlaceholderAlts("no images"), 0);
});

test("the health report counts placeholders without changing the page state", async () => {
  const contentRoot = await mkdtemp(path.join(os.tmpdir(), "kb-image-alt-"));
  try {
    await mkdir(path.join(contentRoot, "tools", "x"), { recursive: true });
    await writeFile(path.join(contentRoot, "_index.md"), "---\ntitle: Root\n---\n[X](tools/x/)\n");
    await writeFile(
      path.join(contentRoot, "tools", "x", "index.md"),
      "---\ntitle: X\nlastReviewed: 2026-12-01\n---\n![Example](x.png)\n![A graph](x.png)\n"
    );
    await writeFile(path.join(contentRoot, "tools", "x", "x.png"), "png");

    const report = createContentHealthReport({ contentRoot, asOf: "2026-12-25" });
    assert.equal(report.summary.placeholderAlts, 1);
    assert.equal(report.pages.find((page) => page.url === "/tools/x/").state, "verified");
    assert.match(renderMarkdown(report), /^- Images with placeholder alternative text: 1$/m);
    assert.match(renderMarkdown(report), /\| 1 image text \|/);
    assert.match(renderSummary(report), /^- Images with placeholder alternative text: 1$/m);
  } finally {
    await rm(contentRoot, { recursive: true, force: true });
  }
});
