import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { buildContentIndex } from "../src/lib/content-index.mjs";
import {
  collectMarkdownTargets,
  createContentResolver,
  hasAnchor,
  isInternalTarget,
  splitTarget
} from "../src/lib/content-graph.mjs";
import { collectAnchors, createRefIndex, slash } from "../src/lib/links.mjs";

const root = process.cwd();
const contentDir = path.join(root, "content");
const index = buildContentIndex({ contentRoot: contentDir, strict: false });
const refIndex = createRefIndex(index.pages);
const contentPages = index.pages.map((page) => ({
  ...page,
  anchors: collectAnchors(page.body, { page, refIndex })
}));
const pagesByFile = new Map(contentPages.map((page) => [path.resolve(page.file), page]));
const resolver = createContentResolver({
  root,
  contentRoot: contentDir,
  pages: contentPages
});
const markdownFiles = [
  ...contentPages.map((page) => page.file),
  path.join(root, "README.md")
].filter((file) => existsSync(file));
const errors = [];
let internalLinks = 0;
let externalLinks = 0;
let protocolLinks = 0;

for (const file of markdownFiles) checkMarkdownFile(file);

console.log(`${markdownFiles.length} Markdown file(s) scanned`);
console.log(`${internalLinks} internal link(s) checked`);
console.log(`${externalLinks} external link(s) inventoried`);
console.log(`${protocolLinks} protocol link(s) inventoried`);

if (errors.length) {
  for (const error of errors) console.error(`error: ${error}`);
  process.exitCode = 1;
}

function checkMarkdownFile(file) {
  const source = slash(path.relative(root, file));
  const page = pagesByFile.get(path.resolve(file)) ?? null;
  // A browser resolves a link from the address of the page, not from its file.
  const baseDir = page ? path.join(contentDir, page.slug) : path.dirname(file);

  for (const target of collectMarkdownTargets(page ? page.body : readFileSync(file, "utf8"))) {
    checkTarget(target, `${source}:${target.line + (page?.lineOffset ?? 0)}`, baseDir, page);
  }
}

function checkTarget(target, location, baseDir, page) {
  const rawTarget = String(target.value ?? "").trim();
  if (!rawTarget || rawTarget.startsWith("javascript:")) return;

  if (/^https?:\/\//i.test(rawTarget)) {
    externalLinks += 1;
    return;
  }

  if (/^[a-z][a-z0-9+.-]*:/i.test(rawTarget)) {
    protocolLinks += 1;
    return;
  }

  if (!isInternalTarget(rawTarget)) return;
  internalLinks += 1;

  const { path: targetPath, fragment } = splitTarget(rawTarget);
  const resolved = target.shortcode
    ? resolver.resolveRef(targetPath, page)
    : resolver.resolve(targetPath, baseDir, page);

  if (!resolved?.file && (!resolved?.page || target.kind === "asset")) {
    const hint = page && !target.shortcode && /\.(?:md|html?)$/i.test(targetPath)
      ? "; pages have no .md or .html address, so link to the folder or use a ref shortcode"
      : "";
    errors.push(`${location}: missing ${target.kind} target ${rawTarget}${hint}`);
    return;
  }

  if (fragment && resolved.page && !hasAnchor(resolved.page.anchors, fragment, target)) {
    errors.push(`${location}: missing anchor #${fragment} in ${resolved.page.url}`);
  }
}
