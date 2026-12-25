import fs from "node:fs";
import path from "node:path";
import MarkdownIt from "markdown-it";
import { buildContentIndex } from "./content-index.mjs";
import { isPrivateContentPath } from "./content-paths.mjs";
import {
  collectAnchors,
  comparePages,
  createRefIndex,
  resolveRef,
  slash,
  slugify,
  withSlashes
} from "./links.mjs";
import { htmlTags, locateTokens } from "./raw-html.mjs";
import { findShortcodes } from "./shortcodes.mjs";

const markdown = new MarkdownIt({ html: true, linkify: false });

/**
 * Build the visible content relationship graph from the canonical content index.
 *
 * The graph deliberately records only explicit page-to-page references. Hierarchy
 * and tag relationships are derived by the runtime so every edge has one clear
 * meaning and link validation can share the exact same resolver.
 */
export function buildContentGraph(options = {}) {
  const contentRoot = path.resolve(
    options.contentRoot ?? path.join(process.cwd(), "content")
  );
  const root = path.resolve(options.root ?? path.dirname(contentRoot));
  const index =
    options.index ??
    buildContentIndex({
      contentRoot,
      strict: options.strict ?? true
    });
  const pages = options.pages ?? index.pages;
  const resolver = createContentResolver({
    root,
    contentRoot,
    pages,
    assets: options.assets
  });
  const edges = [];
  const unresolved = [];
  const pageFindings = new Map(
    pages.map((page) => [page.url, createEmptyFindings()])
  );
  const anchorsByUrl = new Map();

  for (const page of pages) {
    const baseDir = path.join(contentRoot, page.sourceDir || "");
    const findings = pageFindings.get(page.url);
    for (const target of collectMarkdownTargets(page.body)) {
      const rawTarget = String(target.value ?? "").trim();
      if (!rawTarget || rawTarget.startsWith("javascript:")) continue;

      if (/^https?:\/\//i.test(rawTarget)) {
        findings.externalLinks += 1;
        continue;
      }

      if (!isInternalTarget(rawTarget)) {
        findings.protocolLinks += 1;
        continue;
      }

      const parsed = splitTarget(rawTarget);
      const resolved = target.shortcode
        ? resolver.resolveRef(parsed.path, page)
        : resolver.resolve(parsed.path, baseDir, page);

      if (resolved?.file) continue;
      if (!resolved?.page) {
        if (target.kind === "asset") findings.brokenAssets += 1;
        else {
          findings.brokenLinks += 1;
          unresolved.push({
            source: page.relativeFile,
            line: target.line + (page.lineOffset ?? 0),
            target: rawTarget
          });
        }
        continue;
      }

      if (target.kind === "asset") {
        findings.brokenAssets += 1;
        continue;
      }

      if (parsed.fragment) {
        let anchors = anchorsByUrl.get(resolved.page.url);
        if (!anchors) {
          anchors = collectAnchors(resolved.page.body, {
            page: resolved.page,
            refIndex: resolver.refIndex
          });
          anchorsByUrl.set(resolved.page.url, anchors);
        }
        if (!hasAnchor(anchors, parsed.fragment, target)) findings.missingAnchors += 1;
      }

      edges.push({
        fromUrl: page.url,
        toUrl: resolved.page.url,
        kind: "reference",
        line: target.line + (page.lineOffset ?? 0),
        rawTarget,
        fragment: parsed.fragment
      });
    }
  }

  const outgoing = new Map();
  const incoming = new Map();
  for (const page of pages) {
    outgoing.set(page.url, []);
    incoming.set(page.url, []);
  }

  for (const edge of edges) {
    outgoing.get(edge.fromUrl)?.push(edge);
    incoming.get(edge.toUrl)?.push(edge);
  }

  for (const list of [...outgoing.values(), ...incoming.values()]) {
    list.sort((a, b) =>
      a.toUrl.localeCompare(b.toUrl) ||
      a.fromUrl.localeCompare(b.fromUrl) ||
      a.line - b.line ||
      a.rawTarget.localeCompare(b.rawTarget)
    );
  }

  const pagesWithOutgoing = [...outgoing.values()].filter((list) => list.length > 0).length;
  const pagesWithIncoming = [...incoming.values()].filter((list) => list.length > 0).length;
  const isolatedPages = pages
    .filter((page) => !outgoing.get(page.url)?.length && !incoming.get(page.url)?.length)
    .sort(comparePages)
    .map((page) => page.url);
  const uniqueEdges = new Set(edges.map((edge) => `${edge.fromUrl}\u0000${edge.toUrl}`));
  const findingTotals = [...pageFindings.values()].reduce(
    (totals, findings) => {
      for (const key of Object.keys(totals)) totals[key] += findings[key];
      return totals;
    },
    createEmptyFindings()
  );

  return {
    contentRoot,
    root,
    pages,
    resolver,
    edges,
    outgoing,
    incoming,
    pageFindings,
    unresolved,
    summary: {
      pages: pages.length,
      referenceCount: edges.length,
      uniqueReferenceCount: uniqueEdges.size,
      pagesWithOutgoing,
      pagesWithIncoming,
      isolatedPages: isolatedPages.length,
      ...findingTotals
    },
    isolatedPages
  };
}

function createEmptyFindings() {
  return {
    brokenLinks: 0,
    missingAnchors: 0,
    brokenAssets: 0,
    externalLinks: 0,
    protocolLinks: 0
  };
}

/**
 * Create the shared filesystem/site resolver used by graph building and checks.
 */
export function createContentResolver({
  root = process.cwd(),
  contentRoot = path.join(root, "content"),
  pages = [],
  assets
} = {}) {
  const resolvedRoot = path.resolve(root);
  const resolvedContentRoot = path.resolve(contentRoot);
  const pagesByUrl = new Map(pages.map((page) => [page.url, page]));
  const pagesByFile = new Map();
  const refIndex = createRefIndex(pages);

  for (const page of pages) {
    pagesByFile.set(path.resolve(resolvedContentRoot, page.relativeFile), page);
    if (page.file) pagesByFile.set(path.resolve(page.file), page);
  }

  const contentAssets = assets ?? collectContentAssets(resolvedContentRoot);

  return {
    pagesByUrl,
    pagesByFile,
    contentAssets,
    refIndex,
    resolve(targetPath, baseDir, page) {
      return resolveInternalTarget(targetPath, {
        root: resolvedRoot,
        contentRoot: resolvedContentRoot,
        pagesByUrl,
        pagesByFile,
        contentAssets,
        baseDir,
        page
      });
    },
    resolveRef(target, page) {
      return resolveRef(target, page, refIndex);
    }
  };
}

/**
 * Extract Markdown and inline HTML links while retaining body-relative line data.
 */
export function collectMarkdownTargets(source) {
  const targets = [];

  for (const { token, line } of locateTokens(markdown.parse(String(source), {}))) {
    if (token.type === "link_open") {
      targets.push({ kind: "link", value: token.attrGet("href") ?? "", line, shortcode: false });
    } else if (token.type === "image") {
      targets.push({ kind: "asset", value: token.attrGet("src") ?? "", line });
    } else if (token.type === "html_inline" || token.type === "html_block") {
      targets.push(...htmlTargets(token.content, line));
    }
  }
  collectShortcodeTargets(String(source), targets);
  return targets;
}

/**
 * Resolve a link like the site does. A page can only link to the address of
 * another page or to a published file; README.md (no `page`) is read on GitHub,
 * so it may link to any file in the repository.
 */
export function resolveInternalTarget(targetPath, context) {
  const {
    root,
    contentRoot,
    pagesByUrl,
    pagesByFile,
    contentAssets,
    baseDir,
    page
  } = context;

  if (!targetPath) return page ? { page } : { file: baseDir };

  if (targetPath.startsWith("/")) {
    return resolveAbsoluteSiteTarget(targetPath, pagesByUrl, contentAssets, contentRoot);
  }

  const absolute = path.resolve(baseDir, targetPath);
  const contentRelative = slash(path.relative(contentRoot, absolute));
  if (contentRelative !== ".." && !contentRelative.startsWith("../")) {
    const contentTarget = resolveContentRelative(
      contentRelative,
      contentRoot,
      pagesByFile,
      pagesByUrl,
      page
    );
    if (contentTarget) return contentTarget;
  }
  if (page) return null;

  const repoRelative = slash(path.relative(root, absolute));
  if (repoRelative !== ".." && !repoRelative.startsWith("../") && isFile(absolute)) {
    return { file: absolute };
  }

  return null;
}

export function splitTarget(value) {
  const target = String(value).trim();
  const hashIndex = target.indexOf("#");
  const pathPart = hashIndex === -1 ? target : target.slice(0, hashIndex);
  const fragment = hashIndex === -1 ? "" : target.slice(hashIndex + 1).trim();
  const queryIndex = pathPart.indexOf("?");
  const cleanPath = queryIndex === -1 ? pathPart : pathPart.slice(0, queryIndex);

  return {
    path: decodeUri(cleanPath),
    fragment,
    target
  };
}

/**
 * Whether a link's fragment is the id of an element. Browsers compare exactly,
 * but the renderer slugifies the fragment of a `ref` first.
 */
export function hasAnchor(anchors, fragment, { shortcode } = {}) {
  return anchors.has(shortcode ? slugify(fragment) : decodeUri(fragment));
}

export function isInternalTarget(value) {
  const target = String(value ?? "").trim();
  return Boolean(target) &&
    !target.startsWith("javascript:") &&
    !/^https?:\/\//i.test(target) &&
    !/^[a-z][a-z0-9+.-]*:/i.test(target);
}

function collectShortcodeTargets(source, targets) {
  for (const { name, target, line, problem } of findShortcodes(source)) {
    if (name !== "ref" || problem) continue;
    targets.push({ kind: "link", value: target, line, shortcode: true });
  }
}

function resolveAbsoluteSiteTarget(targetPath, pagesByUrl, contentAssets, contentRoot) {
  const normalized = withSlashes(targetPath);
  if (pagesByUrl.has(normalized)) return { page: pagesByUrl.get(normalized) };

  const assetPath = `/${targetPath.replace(/^\/+/, "")}`;
  if (contentAssets.has(assetPath)) {
    return { file: path.join(contentRoot, assetPath.slice(1)) };
  }

  return null;
}

function resolveContentRelative(relative, contentRoot, pagesByFile, pagesByUrl, sourcePage) {
  const normalized = slash(path.posix.normalize(relative));
  const absolute = path.join(contentRoot, normalized);

  if (normalized.endsWith(".md")) {
    if (sourcePage) return null;
    const page = pagesByFile.get(path.resolve(absolute));
    if (page) return { page };
  }

  if (isFile(absolute)) return { file: absolute };

  const indexFile = path.join(absolute, "index.md");
  const indexPage = pagesByFile.get(path.resolve(indexFile));
  if (indexPage) return { page: indexPage };

  const sectionFile = path.join(absolute, "_index.md");
  const sectionPage = pagesByFile.get(path.resolve(sectionFile));
  if (sectionPage) return { page: sectionPage };

  const url = withSlashes(normalized);
  if (pagesByUrl.has(url)) return { page: pagesByUrl.get(url) };

  return null;
}

function collectContentAssets(directory) {
  if (!fs.existsSync(directory)) return new Set();
  return new Set(
    listFiles(directory)
      .filter((file) => !file.endsWith(".md"))
      .map((file) => `/${slash(path.relative(directory, file))}`)
  );
}

function listFiles(directory) {
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    if (isPrivateContentPath(entry.name)) return [];
    const absolute = path.join(directory, entry.name);
    if (entry.isDirectory()) return listFiles(absolute);
    return [absolute];
  });
}

const targetAttributes = new Set(["href", "src", "srcset", "poster"]);

function htmlTargets(html, firstLine) {
  const targets = [];

  for (const { name, end, attributes, line } of htmlTags(html)) {
    if (end) continue;
    for (const [attribute, value] of attributes) {
      if (!targetAttributes.has(attribute) || value === undefined) continue;

      for (const target of attribute === "srcset" ? srcsetUrls(value) : [value]) {
        targets.push({
          kind: attribute === "href" ? "link" : "asset",
          value: target,
          line: firstLine + line,
          attribute,
          element: name,
          shortcode: false
        });
      }
    }
  }
  return targets;
}

function srcsetUrls(value) {
  return String(value)
    .split(",")
    .map((candidate) => candidate.trim().split(/\s+/)[0])
    .filter(Boolean);
}

function decodeUri(value) {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function isFile(value) {
  try {
    return fs.statSync(value).isFile();
  } catch {
    return false;
  }
}
