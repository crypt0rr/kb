import { readdir, readFile, stat } from "node:fs/promises";
import path from "node:path";
import { isPrivateContentPath } from "../src/lib/content-paths.mjs";
import { findLeftoverMarkdown } from "../src/lib/leftover-markdown.mjs";
import { slash } from "../src/lib/links.mjs";
import { cacheRuleProblems } from "./serve-dist.mjs";

const root = process.cwd();
const distDir = path.join(root, "dist");
const requiredFiles = [
  "index.html",
  // Without this file Cloudflare Pages answers every unknown address with the
  // home page and status 200.
  "404.html",
  "_headers",
  "tags/index.html",
  "search.json",
  "sitemap-index.xml",
  "pagefind/pagefind-entry.json",
  "asset-manifest.json",
  "js/kb-app.js",
  "js/kb-commands.js",
  "js/kb-search.js",
  "tools/techniques/kerberoasting/index.html"
];
// The content trust ledger is a maintainer-only report; its derived state must
// never be rendered into public pages or the public search index.
const maintainerOnlyMarkup = ["health-meta", "<dt>Trust</dt>", 'data-pagefind-filter="health"'];
// The production CSP (style-src 'self') blocks inline style attributes, so a
// generated page must not depend on one. The pattern steps over each attribute
// value, so "style=" inside alt/title/content text or escaped code never matches.
const inlineStyleAttribute =
  /<[a-z][a-z0-9-]*(?:\s+[^\s=>"'/]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>"']+))?)*\s+style\s*=/i;
const errors = [];

for (const file of requiredFiles) {
  const absolute = path.join(distDir, file);
  try {
    const fileStat = await stat(absolute);
    if (!fileStat.isFile() || fileStat.size === 0) {
      errors.push(`${file}: missing or empty`);
    }
  } catch {
    errors.push(`${file}: missing`);
  }
}

await expectIncludes("index.html", [
  'data-pagefind-body',
  'data-search-dialog',
  '/js/kb-app.js',
  'Content available under the <a href="https://github.com/crypt0rr/kb/blob/main/LICENSE"'
]);
for (const file of await listGeneratedHtml()) {
  await expectExcludes(file, maintainerOnlyMarkup);
  await expectNoInlineStyles(file);
  await expectNoLeftoverMarkdown(file);
}
await expectSearchIndex();
await expectPageDates();
await expectJson("pagefind/pagefind-entry.json");
await expectAssetManifest();
await expectIncludes("sitemap-index.xml", ["<sitemapindex"]);
await expectHashedCacheFiles();

if (errors.length) {
  for (const error of errors) {
    console.error(`error: ${error}`);
  }
  process.exitCode = 1;
}

async function expectHashedCacheFiles() {
  let source = "";
  try {
    source = await readFile(path.join(distDir, "_headers"), "utf8");
  } catch {
    return;
  }

  const files = (await readdir(distDir, { recursive: true, withFileTypes: true }))
    .filter((entry) => entry.isFile())
    .map((entry) => slash(path.relative(distDir, path.join(entry.parentPath, entry.name))));

  errors.push(...cacheRuleProblems(source, files).map((problem) => `_headers: ${problem}`));
}

async function expectIncludes(file, needles) {
  let body = "";
  try {
    body = await readFile(path.join(distDir, file), "utf8");
  } catch {
    return;
  }

  for (const needle of needles) {
    if (!body.includes(needle)) {
      errors.push(`${file}: expected ${needle}`);
    }
  }
}

async function listGeneratedHtml() {
  let entries = [];
  try {
    entries = await readdir(distDir, { recursive: true });
  } catch {
    return [];
  }

  return entries
    .filter((name) => name.endsWith(".html"))
    .map((name) => name.split(path.sep).join("/"))
    .sort();
}

async function expectExcludes(file, needles) {
  let body = "";
  try {
    body = await readFile(path.join(distDir, file), "utf8");
  } catch {
    return;
  }

  for (const needle of needles) {
    if (body.includes(needle)) {
      errors.push(`${file}: unexpected maintainer-only markup ${needle}`);
    }
  }
}

async function expectNoInlineStyles(file) {
  let body = "";
  try {
    body = await readFile(path.join(distDir, file), "utf8");
  } catch {
    return;
  }

  const match = body.match(inlineStyleAttribute);
  if (match) {
    errors.push(`${file}: inline style attribute blocked by style-src 'self' (${match[0].slice(0, 80)})`);
  }
}

async function expectNoLeftoverMarkdown(file) {
  let body = "";
  try {
    body = await readFile(path.join(distDir, file), "utf8");
  } catch {
    return;
  }

  const article = body.match(/<article\b[^>]*>([\s\S]*)<\/article>/)?.[1] ?? "";
  for (const finding of findLeftoverMarkdown(article)) {
    errors.push(`${file}: ${finding}`);
  }
}

async function expectSearchIndex() {
  let entries;
  try {
    entries = JSON.parse(await readFile(path.join(distDir, "search.json"), "utf8"));
  } catch (error) {
    errors.push(`search.json: invalid JSON (${error.message})`);
    return;
  }

  if (!Array.isArray(entries) || entries.length === 0) {
    errors.push("search.json: expected a non-empty array of pages");
    return;
  }

  const withHealth = entries.filter((entry) => Object.hasOwn(entry ?? {}, "health"));
  if (withHealth.length) {
    errors.push(
      `search.json: ${withHealth.length} entries expose maintainer-only health (first: ${withHealth[0].url})`
    );
  }
}

// `date` is the day a page was added. Only `lastReviewed` says that a page was
// changed or checked later, so only that may be published as modified.
async function expectPageDates() {
  let pages;
  try {
    pages = JSON.parse(await readFile(path.join(distDir, "search.json"), "utf8"));
  } catch {
    return;
  }

  for (const { url, date, lastReviewed } of pages) {
    const file = `${url.slice(1)}index.html`;
    const body = await readFile(path.join(distDir, file), "utf8").catch(() => "");
    const found = {
      added: body.match(/<dt>Added<\/dt><dd>([^<]*)</)?.[1],
      published: body.match(/<meta property="article:published_time" content="([^"]*)"/)?.[1],
      modified: body.match(/<meta property="article:modified_time" content="([^"]*)"/)?.[1]
    };
    const expected = { added: date, published: date, modified: lastReviewed };
    for (const [name, value] of Object.entries(expected)) {
      if (found[name] !== (value ?? undefined)) {
        errors.push(`${file}: ${name} date is ${found[name] ?? "missing"}, expected ${value ?? "none"}`);
      }
    }
  }
}

async function expectJson(file) {
  try {
    JSON.parse(await readFile(path.join(distDir, file), "utf8"));
  } catch (error) {
    errors.push(`${file}: invalid JSON (${error.message})`);
  }
}

async function expectAssetManifest() {
  let manifest;
  try {
    manifest = JSON.parse(await readFile(path.join(distDir, "asset-manifest.json"), "utf8"));
  } catch (error) {
    errors.push(`asset-manifest.json: invalid JSON (${error.message})`);
    return;
  }

  if (!Array.isArray(manifest.assets)) {
    errors.push("asset-manifest.json: expected assets array");
    return;
  }

  if (Object.hasOwn(manifest, "generatedAt")) {
    errors.push("asset-manifest.json: generatedAt must not make builds non-deterministic");
  }

  for (const asset of manifest.assets.filter((item) => isPrivateContentPath(item.path))) {
    errors.push(`asset-manifest.json: private dot-segment asset included (${asset.path})`);
  }

  for (const asset of manifest.assets) {
    const size = await stat(path.join(distDir, asset.path)).then(
      (info) => info.size,
      () => null
    );
    if (size !== asset.bytes) {
      errors.push(
        `asset-manifest.json: ${asset.path} ${size === null ? "does not exist" : "has another size"} in dist/`
      );
    }
  }
}
