import { readFileSync } from "node:fs";
import { readdir, readFile, stat } from "node:fs/promises";
import path from "node:path";
import { buildContentIndex } from "../src/lib/content-index.mjs";
import {
  ignoredContentDirectories,
  ignoredContentFiles,
  isIgnoredContentPath,
  isPortableName,
  isPrivateContentPath
} from "../src/lib/content-paths.mjs";
import { isValidDateValue } from "../src/lib/date.mjs";
import { collectExternalMediaSources, describeExternalSource } from "../src/lib/external-media.mjs";
import { createRefIndex, resolveRef, slash } from "../src/lib/links.mjs";
import { parseCascade } from "../src/lib/metadata.mjs";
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

const contentFiles = [];
const pages = [];
const errors = [];
const allowedWarnings = [];
const reportedMetadataErrors = new Set();
const flagged = new Map();
const resourcePatterns = new Map();
const policy = await readPolicy();
const allowedAssetWarnings = (policy.allowedAssetWarnings ?? []).map((entry) => ({
  matcher: globToRegExp(entry.path),
  reason: entry.reason
}));

await walk(contentDir);
await parsePages();
validatePages();
validateRefsAndShortcodes();
validateExternalMedia();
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

    if (entry.isDirectory()) {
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
    const lineOffset = shortcodes.length ? bodyLineOffset(page) : 0;
    const resourceRegexes = new Map();

    for (const { name, args, attrs, target, line, end, problem } of shortcodes) {
      const location = `${page.relativeFile}:${line + lineOffset}`;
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
          errors.push(`${page.relativeFile}: unresolved ref ${target}`);
        } else if (resolved.ambiguous) {
          const urls = resolved.candidates.map((candidate) => candidate.url).join(", ");
          errors.push(`${page.relativeFile}: ambiguous ref ${target} matches ${urls}; use a path`);
        }
      }

      if (name === "youtube" && !isValidYoutubeId(args)) {
        errors.push(`${page.relativeFile}: youtube shortcode requires a safe video id`);
      }

      if (name === "gist" && !parseGistReference(args)) {
        errors.push(`${page.relativeFile}: gist shortcode requires an owner and gist id`);
      }

      if (name === "resources" || name === "attachments") {
        const directory = resourceDirectory(attrs.directory);
        const resources = resourceRegexes.get(directory) ?? [];
        const pattern = attrs.pattern ? safeRegex(attrs.pattern, page.relativeFile) : null;
        resources.push({ pattern });
        resourceRegexes.set(directory, resources);

        const pageDir = path.join(contentDir, page.sourceDir);
        if (!draft && pattern !== false && !listResourceFiles(pageDir, attrs).length) {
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

    if (resourceRegexes.size) {
      for (const [directory, patterns] of resourceRegexes) {
        resourcePatterns.set(
          resourceKey(page.sourceDir, directory),
          patterns.filter((item) => item.pattern !== false)
        );
      }
    }
  }
}

function validateExternalMedia() {
  for (const page of pages) {
    const sources = collectExternalMediaSources(page.body);
    if (!sources.length) continue;

    const lineOffset = bodyLineOffset(page);
    for (const source of sources) {
      errors.push(`${page.relativeFile}:${source.line + lineOffset}: ${describeExternalSource(source)}`);
    }
  }
}

// Page bodies exclude frontmatter and are trimmed; map body lines back to file lines.
function bodyLineOffset(page) {
  try {
    const raw = readFileSync(page.file, "utf8");
    const start = raw.lastIndexOf(page.body);
    return start === -1 ? 0 : raw.slice(0, start).split("\n").length - 1;
  } catch {
    return 0;
  }
}

function validateAssets() {
  for (const file of contentFiles) {
    const relative = slash(path.relative(root, file));
    const entryName = path.basename(file);
    const extension = path.extname(entryName).toLowerCase();

    if (extension === ".html" || extension === ".htm") {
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
  const filesDirAssets = [];

  for (const file of contentFiles) {
    const relative = slash(path.relative(root, file));
    const entryName = path.basename(file);
    const size = (await stat(file)).size;

    if (size > maxBytes) {
      oversized.push(`${relative} (${formatBytes(size)})`);
    }

    if (relative.includes("/files/")) {
      filesDirAssets.push({ file, relative, entryName });
    } else if (pageImage.test(entryName) && size > maxImageBytes) {
      errors.push(
        `${relative}: ${formatBytes(size)} is too large for an image on a page (at most ${formatBytes(maxImageBytes)}); save it smaller or as WebP`
      );
    }
  }

  for (const [extension, files] of [...flagged.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    console.log(`${extension}: ${files.length} content asset(s)`);
  }

  for (const asset of filesDirAssets) {
    const resourceLocation = resourceLocationForAsset(asset.file);
    if (!resourceLocation) continue;

    const patterns = resourcePatterns.get(
      resourceKey(resourceLocation.pageDir, resourceLocation.directory)
    );
    if (!patterns?.length) {
      reportAssetFinding(asset.relative, "file is not referenced by a resources shortcode");
      continue;
    }

    const matched = patterns.some(({ pattern }) => !pattern || pattern.test(asset.entryName));
    if (!matched) {
      reportAssetFinding(asset.relative, "file does not match any resources shortcode pattern");
    }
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
    `${message}; reference it with a resources/attachments shortcode or add an allowedAssetWarnings entry`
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

function safeRegex(pattern, source) {
  try {
    return new RegExp(pattern);
  } catch (error) {
    errors.push(`${source}: invalid resources pattern ${pattern}: ${error.message}`);
    return false;
  }
}

function resourceLocationForAsset(file) {
  const parts = path.relative(contentDir, file).split(path.sep);
  const filesIndex = parts.lastIndexOf("files");
  if (filesIndex <= 0 || filesIndex === parts.length - 1) return null;

  return {
    pageDir: slash(parts.slice(0, filesIndex).join(path.sep)),
    directory: slash(parts.slice(filesIndex + 1, -1).join(path.sep))
  };
}

function resourceKey(pageDir, directory) {
  return `${pageDir}\0${directory}`;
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
