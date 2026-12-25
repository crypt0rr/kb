import assert from "node:assert/strict";
import { access, readFile } from "node:fs/promises";
import test from "node:test";
import { buildContentIndex } from "../src/lib/content-index.mjs";

const source = await readFile(new URL("../public/_redirects", import.meta.url), "utf8");
const rules = source.trim().split("\n");

test("redirects permanently from a removed address to an existing page", async () => {
  const pages = buildContentIndex().pages;
  const urls = new Set(pages.map((page) => page.url));
  const seen = new Set();

  for (const line of rules.filter((rule) => !rule.includes("*"))) {
    const [from, to, status, ...rest] = line.split(" ");
    assert.equal(status, "301", line);
    assert.deepEqual(rest, [], line);
    assert.ok(!urls.has(`${from.replace(/\/$/, "")}/`), `${from} is a published page, so the redirect would hide it`);
    assert.ok(urls.has(to), `${to} is not a published page`);
    assert.ok(!seen.has(from), `${from} is listed twice`);
    seen.add(from);
  }

  // Cloudflare Pages matches the address exactly, so each one needs both forms.
  for (const from of seen) {
    const other = from.endsWith("/") ? from.slice(0, -1) : `${from}/`;
    assert.ok(seen.has(other), `${other} is missing`);
  }
});

test("sends removed download folders to Microsoft and hides no published file", async () => {
  const folders = rules.filter((rule) => rule.includes("*"));
  assert.equal(folders.length, 2);

  for (const line of folders) {
    const [from, to, status, ...rest] = line.split(" ");
    assert.equal(to, "https://live.sysinternals.com/:splat", line);
    assert.equal(status, "302", line);
    assert.deepEqual(rest, [], line);
    // A redirect wins over a file at the same address.
    const folder = new URL(`../content${from.replace(/\*$/, "")}`, import.meta.url);
    await assert.rejects(access(folder), { code: "ENOENT" }, line);
  }
});
