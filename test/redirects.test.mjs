import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { buildContentIndex } from "../src/lib/content-index.mjs";

test("redirects permanently from a removed address to an existing page", async () => {
  const source = await readFile(new URL("../public/_redirects", import.meta.url), "utf8");
  const pages = buildContentIndex().pages;
  const urls = new Set(pages.map((page) => page.url));
  const seen = new Set();

  for (const line of source.trim().split("\n")) {
    const [from, to, status, ...rest] = line.split(" ");
    assert.equal(status, "301", line);
    assert.deepEqual(rest, [], line);
    assert.ok(!urls.has(from), `${from} is a published page, so the redirect would hide it`);
    assert.ok(urls.has(to), `${to} is not a published page`);
    assert.ok(!seen.has(from), `${from} is listed twice`);
    seen.add(from);
  }
});
