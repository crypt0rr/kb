import { readdir, readFile, stat } from "node:fs/promises";
import path from "node:path";
import {
  collectMarkdownTargets,
  createContentResolver,
  splitTarget
} from "../src/lib/content-graph.mjs";
import { buildContentIndex } from "../src/lib/content-index.mjs";
import {
  ignoredContentDirectories,
  ignoredContentFiles,
  isIgnoredContentPath,
  isPortableName,
  isPrivateContentPath,
  publishProblem
} from "../src/lib/content-paths.mjs";
import { isValidDateValue } from "../src/lib/date.mjs";
import { collectExternalMediaSources, describeExternalSource } from "../src/lib/external-media.mjs";
import { createRefIndex, resolveRef, slash } from "../src/lib/links.mjs";
import { parseCascade } from "../src/lib/metadata.mjs";
import { findRawHtmlProblems } from "../src/lib/raw-html.mjs";
import {
  findShortcodes,
  isValidYoutubeId,
  listResourceFiles,
  parseGistReference,
  resourceDirectory
} from "../src/lib/shortcodes.mjs";
import { checkDownloadSources, sourcesPath } from "./download-sources.mjs";

const root = process.cwd();
const contentDir = path.join(root, "content");
const policyFile = path.join(root, "scripts", "content-policy.json");
const maxBytes = 25 * 1024 * 1024;
// npm run smoke also limits all images of one page together. An SVG file is only
// covered by that, because a page may link to a large one without loading it.
const maxImageBytes = 1024 * 1024;
const pageImage = /\.(?:avif|gif|jpe?g|png|webp)$/i;
const maxWarnings = Number(process.env.CHECK_CONTENT_MAX_WARNINGS ?? 30);
const reportedExtensions = new Set([
  ".bat",
  ".bin",
  ".bz2",
  ".cmd",
  ".dll",
  ".dmg",
  ".exe",
  ".jar",
  ".msi",
  ".ps1",
  ".py",
  ".sh",
  ".tar",
  ".tgz",
  ".zip"
]);
const pageStatuses = new Set(["active", "deprecated", "archived"]);
// The frontmatter fields the site reads, by their lower-case name.
const pageFields = new Map(
  [
    "title",
    "description",
    "date",
    "lastReviewed",
    "draft",
    "hidden",
    "weight",
    "tags",
    "status",
    "platforms",
    "cascade"
  ].map((field) => [field.toLowerCase(), field])
);

const contentFiles = [];
const contentFolders = [];
const pages = [];
const errors = [];
const allowedWarnings = [];
const reportedMetadataErrors = new Set();
const flagged = new Map();
// Absolute paths of the files that a page shows, links or lists.
const usedFiles = new Set();
const policy = await readPolicy();
const allowedAssetWarnings = (policy.allowedAssetWarnings ?? []).map((entry) => ({
  matcher: globToRegExp(entry.path),
  reason: entry.reason
}));

await walk(contentDir);
await parsePages();
validatePages();
validateRefsAndShortcodes();
validateRawHtml();
validateTargets();
validateAssets();
await printAssetSummary();
await validateDownloadSources();

if (allowedWarnings.length) {
  console.warn(`${allowedWarnings.length} allowed asset warning(s)`);
  if (maxWarnings === 0) {
    for (const warning of allowedWarnings) {
      console.warn(`allowed warning: ${warning}`);
    }
  }
}

if (errors.length) {
  for (const error of errors) {
    console.error(`error: ${error}`);
  }
  process.exitCode = 1;
}

async function walk(dir) {
  const entries = await readdir(dir, { withFileTypes: true });

  for (const entry of entries) {
    const absolute = path.join(dir, entry.name);
    const relative = slash(path.relative(contentDir, absolute));
    if (isIgnoredContentPath(relative, { directory: entry.isDirectory() })) {
      continue;
    }

    // Backslashes would otherwise turn into folders in the asset manifest.
    if (!isPortableName(entry.name)) {
      errors.push(
        `content/${relative}: Windows cannot store the name ${JSON.stringify(entry.name)}; avoid <>:"|?*\\, control characters, reserved names, and a trailing dot or space`
      );
    }

    const problem = publishProblem(relative, entry);
    if (problem) {
      errors.push(`content/${relative}: ${problem}`);
      continue;
    }

    if (entry.isDirectory()) {
      contentFolders.push(absolute);
      await walk(absolute);
      continue;
    }

    if (isPrivateContentPath(relative)) {
      errors.push(
        `content/${relative}: private dot-segment path under content/; the build never publishes it, so remove it from content/ (only ${[...ignoredContentFiles].join(" and ")} files and the ${[...ignoredContentDirectories].join(", ")} cache are allowed)`
      );
      continue;
    }

    if (!entry.name.endsWith(".md")) contentFiles.push(absolute);
  }
}

function parsePages() {
  const index = buildContentIndex({
    contentRoot: contentDir,
    includeDrafts: true,
    strict: false
  });

  for (const record of index.allPages) {
    pages.push({
      file: record.file,
      relativeFile: record.relativeFile,
      sourceDir: record.sourceDir,
      slug: record.slug,
      url: record.url,
      title: record.title,
      frontmatter: record.frontmatter,
      effectiveFrontmatter: record.effectiveFrontmatter,
      metadataProvenance: record.metadataProvenance,
      metadataErrors: record.metadataErrors,
      lineOffset: record.lineOffset,
      body: record.body
    });
  }
}

function validatePages() {
  const urls = new Map();

  for (const page of pages) {
    const matches = urls.get(page.url) ?? [];
    matches.push(page.relativeFile);
    urls.set(page.url, matches);

    for (const metadataError of page.metadataErrors) {
      if (!reportedMetadataErrors.has(metadataError)) {
        reportedMetadataErrors.add(metadataError);
        errors.push(metadataError);
      }
    }

    validateFields(page.frontmatter, page.relativeFile);

    if (page.url !== "/" && !String(page.frontmatter.title ?? "").trim()) {
      errors.push(`${page.relativeFile}: missing frontmatter title`);
    }

    if (page.frontmatter.tags !== undefined) {
      const tags = page.frontmatter.tags;
      const valid =
        typeof tags === "string" ||
        (Array.isArray(tags) && tags.every((tag) => typeof tag === "string"));
      if (!valid) errors.push(`${page.relativeFile}: tags must be a string or string array`);
    }

    if (page.frontmatter.weight !== undefined && !Number.isFinite(Number(page.frontmatter.weight))) {
      errors.push(`${page.relativeFile}: weight must be numeric`);
    }

    for (const field of ["date", "lastReviewed"]) {
      if (
        page.frontmatter[field] !== undefined &&
        !isValidDateValue(page.frontmatter[field])
      ) {
        errors.push(`${page.relativeFile}: ${field} must start with a valid YYYY-MM-DD date`);
      }
    }

    if (
      page.frontmatter.status !== undefined &&
      !pageStatuses.has(String(page.frontmatter.status).trim().toLowerCase())
    ) {
      errors.push(`${page.relativeFile}: status must be active, deprecated, or archived`);
    }

    if (page.frontmatter.platforms !== undefined) {
      const platforms = page.frontmatter.platforms;
      const valid =
        typeof platforms === "string" ||
        (Array.isArray(platforms) && platforms.every((platform) => typeof platform === "string"));
      if (!valid) errors.push(`${page.relativeFile}: platforms must be a string or string array`);
    }

    if (
      page.frontmatter.cascade !== undefined &&
      !page.metadataErrors.some((error) => error.startsWith(`${page.relativeFile}:`))
    ) {
      try {
        const cascade = parseCascade(page.frontmatter.cascade, page.relativeFile);
        validateFields(cascade, page.relativeFile, "cascade.");
        validateCascadeFields(cascade, page.relativeFile);
      } catch (error) {
        errors.push(error.message);
      }
    }

    validateEffectiveMetadata(page);
  }

  for (const [url, files] of urls) {
    if (files.length > 1) {
      errors.push(`duplicate URL ${url}: ${files.join(", ")}`);
    }
  }
}

// The site only acts on the booleans true and false and on the exact field name,
// so `draft: yes` or `Draft: true` would publish the page.
function validateFields(frontmatter, file, prefix = "") {
  for (const field of Object.keys(frontmatter)) {
    const known = pageFields.get(field.toLowerCase());
    if (known && known !== field) {
      errors.push(`${file}: ${prefix}${field} must be written as ${known}`);
    }
  }

  for (const field of ["draft", "hidden"]) {
    if (frontmatter[field] !== undefined && typeof frontmatter[field] !== "boolean") {
      errors.push(`${file}: ${prefix}${field} must be true or false, without quotes`);
    }
  }
}

function validateEffectiveMetadata(page) {
  const metadata = page.effectiveFrontmatter;

  if (metadata.tags !== undefined) {
    const tags = metadata.tags;
    const valid =
      typeof tags === "string" ||
      (Array.isArray(tags) && tags.every((tag) => typeof tag === "string"));
    if (!valid) errors.push(`${page.relativeFile}: effective tags must be a string or string array`);
  }

  if (metadata.weight !== undefined && !Number.isFinite(Number(metadata.weight))) {
    errors.push(`${page.relativeFile}: effective weight must be numeric`);
  }

  for (const field of ["date", "lastReviewed"]) {
    if (metadata[field] !== undefined && !isValidDateValue(metadata[field])) {
      errors.push(`${page.relativeFile}: effective ${field} must start with a valid YYYY-MM-DD date`);
    }
  }

  if (
    metadata.status !== undefined &&
    !pageStatuses.has(String(metadata.status).trim().toLowerCase())
  ) {
    errors.push(`${page.relativeFile}: effective status must be active, deprecated, or archived`);
  }

  if (metadata.platforms !== undefined) {
    const platforms = metadata.platforms;
    const valid =
      typeof platforms === "string" ||
      (Array.isArray(platforms) && platforms.every((platform) => typeof platform === "string"));
    if (!valid) {
      errors.push(`${page.relativeFile}: effective platforms must be a string or string array`);
    }
  }
}

function validateCascadeFields(cascade, file) {
  if (cascade.tags !== undefined) {
    const valid =
      typeof cascade.tags === "string" ||
      (Array.isArray(cascade.tags) && cascade.tags.every((tag) => typeof tag === "string"));
    if (!valid) errors.push(`${file}: cascade.tags must be a string or string array`);
  }

  if (cascade.platforms !== undefined) {
    const valid =
      typeof cascade.platforms === "string" ||
      (Array.isArray(cascade.platforms) &&
        cascade.platforms.every((platform) => typeof platform === "string"));
    if (!valid) errors.push(`${file}: cascade.platforms must be a string or string array`);
  }

  for (const field of ["date", "lastReviewed"]) {
    if (cascade[field] !== undefined && !isValidDateValue(cascade[field])) {
      errors.push(`${file}: cascade.${field} must start with a valid YYYY-MM-DD date`);
    }
  }

  if (
    cascade.status !== undefined &&
    !pageStatuses.has(String(cascade.status).trim().toLowerCase())
  ) {
    errors.push(`${file}: cascade.status must be active, deprecated, or archived`);
  }
}

function validateRefsAndShortcodes() {
  // Refs on published pages resolve exactly as the renderer does: drafts are
  // never rendered, so they are not valid targets. Drafts themselves are not
  // rendered either, so their refs may also point at other drafts.
  const publishedRefIndex = createRefIndex(
    pages.filter((page) => page.effectiveFrontmatter.draft !== true)
  );
  const draftRefIndex = createRefIndex(pages);

  for (const page of pages) {
    const draft = page.effectiveFrontmatter.draft === true;
    const refIndex = draft ? draftRefIndex : publishedRefIndex;
    const shortcodes = findShortcodes(page.body);

    for (const { name, args, attrs, target, line, end, problem } of shortcodes) {
      const location = `${page.relativeFile}:${line + page.lineOffset}`;
      if (problem) {
        errors.push(`${location}: ${problem}`);
        continue;
      }
      if (page.body[end] === "}") {
        errors.push(`${location}: shortcode ${name} has an extra closing brace`);
      }

      if (name === "ref") {
        const resolved = resolveRef(target, page, refIndex);
        if (!resolved.page) {
          errors.push(`${location}: unresolved ref ${target}`);
        } else if (resolved.ambiguous) {
          const urls = resolved.candidates.map((candidate) => candidate.url).join(", ");
          errors.push(`${location}: ambiguous ref ${target} matches ${urls}; use a path`);
        }
      }

      if (name === "youtube" && !isValidYoutubeId(args)) {
        errors.push(`${location}: youtube shortcode requires a safe video id`);
      }

      if (name === "gist" && !parseGistReference(args)) {
        errors.push(`${location}: gist shortcode requires an owner and gist id`);
      }

      if (name === "resources" || name === "attachments") {
        const directory = resourceDirectory(attrs.directory);
        const valid = !attrs.pattern || isValidPattern(attrs.pattern, location);
        const pageDir = path.join(contentDir, page.sourceDir);
        // One error is enough: a broken pattern does not also make its files unused.
        const files = listResourceFiles(pageDir, valid ? attrs : { directory });
        for (const file of files) usedFiles.add(path.join(pageDir, "files", directory, file));

        if (!draft && valid && !files.length) {
          errors.push(
            `${location}: ${name} shortcode matches no file in files/${directory && `${directory}/`}`
          );
        }
      }
    }

    const count = (name) => shortcodes.filter((shortcode) => shortcode.name === name).length;
    if (count("notice") !== count("/notice")) {
      errors.push(`${page.relativeFile}: unbalanced notice shortcode`);
    }
  }
}

function validateRawHtml() {
  for (const page of pages) {
    for (const { line, message } of findRawHtmlProblems(page.body)) {
      errors.push(`${page.relativeFile}:${line + page.lineOffset}: ${message}`);
    }
  }
}

function validateTargets() {
  const resolver = createContentResolver({ root, contentRoot: contentDir, pages });

  for (const page of pages) {
    const targets = collectMarkdownTargets(page.body);

    for (const source of collectExternalMediaSources(page.body, targets)) {
      errors.push(
        `${page.relativeFile}:${source.line + page.lineOffset}: ${describeExternalSource(source)}`
      );
    }

    // Files of drafts are published too, so a draft counts as a page that uses them.
    const pageDir = path.join(contentDir, page.sourceDir);
    for (const { value, shortcode } of targets) {
      const target = shortcode ? null : resolver.resolve(splitTarget(value).path, pageDir, page);
      if (target?.file) usedFiles.add(target.file);
    }
  }
}

function validateAssets() {
  // The build writes a page as <url>index.html, so a file cannot have that name
  // or the name of the page's folder, and a folder cannot have the first name.
  const pagePaths = new Map(
    pages.flatMap(({ url }) => [
      [url.slice(1, -1), url],
      [`${url.slice(1)}index.html`, url]
    ])
  );
  const pageProblem = (file) => {
    const url = pagePaths.get(slash(path.relative(contentDir, file)));
    return url && `${slash(path.relative(root, file))}: the build writes the page ${url} here; rename it`;
  };

  for (const folder of contentFolders) {
    const problem = path.basename(folder) === "index.html" && pageProblem(folder);
    if (problem) errors.push(problem);
  }

  for (const file of contentFiles) {
    const relative = slash(path.relative(root, file));
    const entryName = path.basename(file);
    const extension = path.extname(entryName).toLowerCase();

    const problem = pageProblem(file);
    if (problem) {
      errors.push(problem);
    } else if (extension === ".html" || extension === ".htm") {
      errors.push(
        `${relative}: the site's Content-Security-Policy blocks inline scripts and styles in published HTML; offer it as a zip`
      );
    }

    if (reportedExtensions.has(extension)) {
      const files = flagged.get(extension) ?? [];
      files.push(relative);
      flagged.set(extension, files);
    }
  }
}

async function printAssetSummary() {
  const oversized = [];

  for (const file of contentFiles) {
    const relative = slash(path.relative(root, file));
    const size = (await stat(file)).size;

    if (size > maxBytes) {
      oversized.push(`${relative} (${formatBytes(size)})`);
    }

    if (!relative.includes("/files/") && pageImage.test(relative) && size > maxImageBytes) {
      errors.push(
        `${relative}: ${formatBytes(size)} is too large for an image on a page (at most ${formatBytes(maxImageBytes)}); save it smaller or as WebP`
      );
    }
    if (!usedFiles.has(file)) reportAssetFinding(relative, "no page uses this file");
  }

  for (const [extension, files] of [...flagged.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    console.log(`${extension}: ${files.length} content asset(s)`);
  }

  if (oversized.length) {
    errors.push(`content assets over ${formatBytes(maxBytes)}:\n- ${oversized.join("\n- ")}`);
  }
}

async function validateDownloadSources() {
  const result = await checkDownloadSources(root, contentFiles);
  errors.push(...result.errors);
  console.log(
    `${result.total} download(s) checked against ${sourcesPath}, ${result.unknown.length} with an unknown source`
  );
}

function reportAssetFinding(relative, reason) {
  const message = `${relative}: ${reason}`;
  const allowed = allowedAssetWarnings.find((entry) => entry.matcher.test(relative));
  if (allowed) {
    allowedWarnings.push(`${message} (${allowed.reason})`);
    return;
  }

  errors.push(
    `${message}; show it, link it or list it with a resources/attachments shortcode, delete it, or add an allowedAssetWarnings entry`
  );
}

async function readPolicy() {
  let raw;
  try {
    raw = await readFile(policyFile, "utf8");
  } catch (error) {
    errors.push(`unable to read ${slash(path.relative(root, policyFile))}: ${error.message}`);
    return {};
  }

  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed.allowedAssetWarnings)) {
      errors.push("scripts/content-policy.json: allowedAssetWarnings must be an array");
      return {};
    }
    if (
      !parsed.allowedAssetWarnings.every((item) =>
        [item?.path, item?.reason].every((value) => typeof value === "string" && value.trim())
      )
    ) {
      errors.push(
        "scripts/content-policy.json: allowedAssetWarnings entries need a non-empty path and reason"
      );
      return {};
    }
    return parsed;
  } catch (error) {
    errors.push(`scripts/content-policy.json: invalid JSON (${error.message})`);
    return {};
  }
}

function globToRegExp(pattern) {
  let source = "^";
  for (let index = 0; index < pattern.length; index += 1) {
    const char = pattern[index];
    const next = pattern[index + 1];

    if (char === "*" && next === "*") {
      source += ".*";
      index += 1;
      continue;
    }

    if (char === "*") {
      source += "[^/]*";
      continue;
    }

    source += escapeRegExp(char);
  }
  return new RegExp(`${source}$`);
}

function escapeRegExp(value) {
  return value.replace(/[\\^$+?.()|[\]{}]/g, "\\$&");
}

function isValidPattern(pattern, location) {
  try {
    new RegExp(pattern);
    return true;
  } catch (error) {
    errors.push(`${location}: invalid resources pattern ${pattern}: ${error.message}`);
    return false;
  }
}

function formatBytes(bytes) {
  const units = ["B", "KB", "MB", "GB"];
  let value = bytes;
  let unit = 0;

  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }

  return `${value.toFixed(value >= 10 || unit === 0 ? 0 : 1)} ${units[unit]}`;
}
