import fs from "node:fs";
import path from "node:path";
import { buildContentIndex, normalizeWeight } from "./content-index.mjs";
import { buildContentGraph } from "./content-graph.mjs";
import { normalizeDate } from "./date.mjs";
import { highlightCode } from "./highlight.mjs";
import {
  createMarkdown,
  createRefIndex,
  refHref,
  resolveRef,
  withSlashes,
  type RefIndex
} from "./links.mjs";
import {
  canonicalTag,
  parseCascade,
  tagKey,
  uniqueStrings
} from "./metadata.mjs";
import {
  listResourceFiles,
  parseGistReference,
  replaceShortcodes,
  resourceDirectory,
  type Shortcode
} from "./shortcodes.mjs";

const contentRoot = path.join(process.cwd(), "content");
const pageCollator = new Intl.Collator("en", { sensitivity: "base", numeric: true });

export type KbPage = {
  file: string;
  relativeFile: string;
  sourceDir: string;
  slug: string;
  url: string;
  title: string;
  description: string;
  body: string;
  frontmatter: Record<string, any>;
  weight: number;
  date?: string;
  lastReviewed?: string;
  status?: "active" | "deprecated" | "archived";
  platforms: string[];
  tags: string[];
  metadataErrors: string[];
  metadataProvenance: Record<string, { source: string; kind: "cascade" | "explicit" }>;
  parentUrl: string | null;
  section: string;
  children: KbPage[];
  breadcrumbs: KbPage[];
};

export type PageConnection = {
  page: KbPage;
  kind: "reference" | "referenced-by" | "parent" | "child" | "related";
  reason: string;
  score: number;
};

let cache: KbPage[] | null = null;
let urlMap: Map<string, KbPage> | null = null;
let refIndex: RefIndex<KbPage> | null = null;
let contentGraph: ContentGraph | null = null;

type ContentRecord = {
  file: string;
  relativeFile: string;
  sourceDir: string;
  slug: string;
  url: string;
  section: string;
  body: string;
  effectiveFrontmatter: Record<string, any>;
  metadataProvenance: Record<string, { source: string; kind: "cascade" | "explicit" }>;
  metadataErrors: string[];
  parentUrl: string | null;
  children: ContentRecord[];
};

type ContentIndex = {
  pages: ContentRecord[];
};

type ContentGraphEdge = {
  fromUrl: string;
  toUrl: string;
  kind: "reference";
  line: number;
  rawTarget: string;
  fragment: string;
};

type ContentGraphFindings = {
  brokenLinks: number;
  missingAnchors: number;
  brokenAssets: number;
  externalLinks: number;
  protocolLinks: number;
};

type ContentGraph = {
  outgoing: Map<string, ContentGraphEdge[]>;
  incoming: Map<string, ContentGraphEdge[]>;
  pageFindings: Map<string, ContentGraphFindings>;
  summary: {
    pages: number;
    referenceCount: number;
    uniqueReferenceCount: number;
    pagesWithOutgoing: number;
    pagesWithIncoming: number;
    isolatedPages: number;
    brokenLinks: number;
    missingAnchors: number;
    brokenAssets: number;
    externalLinks: number;
    protocolLinks: number;
  };
};

const md = createMarkdown({ highlight: highlightCode });

const defaultLinkOpen =
  md.renderer.rules.link_open ??
  ((tokens, idx, options, _env, self) => self.renderToken(tokens, idx, options));

md.renderer.rules.link_open = (tokens, idx, options, env, self) => {
  const href = tokens[idx].attrGet("href");
  if (typeof href === "string" && /^https?:\/\//i.test(href)) {
    tokens[idx].attrSet("target", "_blank");
    tokens[idx].attrSet("rel", "noopener noreferrer");
  }
  return defaultLinkOpen(tokens, idx, options, env, self);
};

// markdown-it renders GFM column alignment as style="text-align:…", which the
// production CSP (style-src 'self') blocks, so it becomes an align-* class.
for (const rule of ["th_open", "td_open"]) {
  md.renderer.rules[rule] = (tokens, idx, options, _env, self) => {
    const token = tokens[idx];
    const alignment = String(token.attrGet("style") ?? "").match(/^text-align:(left|center|right)$/)?.[1];
    if (alignment) {
      token.attrs = (token.attrs ?? []).filter(([name]) => name !== "style");
      token.attrJoin("class", `align-${alignment}`);
    }
    return self.renderToken(tokens, idx, options);
  };
}

export function getPages() {
  if (cache) return cache;

  const index = buildContentIndex({ contentRoot }) as ContentIndex;
  const graph = buildContentGraph({ contentRoot, index }) as ContentGraph;
  const pageMap = new Map(index.pages.map((record) => [record.url, toKbPage(record)]));
  const pages = [...pageMap.values()];
  const byUrl = new Map(pages.map((page) => [page.url, page]));

  for (const record of index.pages) {
    const page = pageMap.get(record.url);
    if (!page) continue;
    page.parentUrl = record.parentUrl;
    page.children = record.children
      .map((child) => pageMap.get(child.url))
      .filter((child): child is KbPage => Boolean(child));
    page.children.sort(sortPages);
    page.breadcrumbs = buildBreadcrumbs(page, byUrl);
  }

  pages.sort(sortPages);
  cache = pages;
  urlMap = byUrl;
  refIndex = createRefIndex(pages);
  contentGraph = graph;
  return pages;
}

export function getPageByUrl(url: string) {
  getPages();
  return urlMap?.get(withSlashes(url)) ?? null;
}

export function getRootSections() {
  return getPages().filter((page) => page.parentUrl === "/");
}

export function getDescendantLeafCount(page: KbPage) {
  return visibleChildren(page).reduce((count, child) => count + countLeafPage(child), 0);
}

// Groups tags by slug, so spellings that differ only in case or punctuation
// are one tag labelled with the first spelling seen, and counts each page once.
export function groupTags(pages: Pick<KbPage, "tags">[]) {
  const tags = new Map<string, { tag: string; count: number }>();
  for (const page of pages) {
    const seen = new Set<string>();
    for (const tag of page.tags) {
      const key = tagKey(tag);
      if (seen.has(key)) continue;
      seen.add(key);
      const current = tags.get(key) ?? { tag: canonicalTag(tag), count: 0 };
      current.count += 1;
      tags.set(key, current);
    }
  }
  return tags;
}

// Maps a page's tags to the grouped labels, so the values a page indexes match
// the options and counts that getAllTags() offers.
export function labelTags(tags: string[], groups: ReturnType<typeof groupTags>) {
  return [...new Set(tags.map((tag) => groups.get(tagKey(tag))?.tag ?? tag))];
}

let tagGroups: ReturnType<typeof groupTags> | null = null;

function getTagGroups() {
  tagGroups ??= groupTags(getPages());
  return tagGroups;
}

export function getAllTags() {
  return [...getTagGroups().values()].sort((a, b) => a.tag.localeCompare(b.tag));
}

// The values a page writes to data-pagefind-filter="tag".
export function getFilterTags(page: KbPage) {
  return labelTags(page.tags, getTagGroups());
}

export function getPopularTags(limit = 18) {
  return getAllTags()
    .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag))
    .slice(0, limit);
}

export function getPagesByTag(tag: string) {
  const requested = tagSlug(canonicalTag(tag));
  return getPages()
    .filter((page) => page.tags.some((item) => tagSlug(item) === requested))
    .sort(sortPages);
}

// The number of pages the "Explore from here" block shows.
const connectionLimit = 8;

let generalTags: Set<string> | null = null;

// The tags that only say which section a page is in, such as Other: a section
// gives them to all of its pages, and it has more pages than the block can show.
// Two pages that only share such a tag are not related in a useful way.
export function getGeneralTags() {
  if (generalTags) return generalTags;

  generalTags = new Set();
  for (const page of getPages()) {
    if (page.frontmatter.cascade === undefined || countDescendants(page) <= connectionLimit) continue;
    try {
      const { tags } = parseCascade(page.frontmatter.cascade, page.relativeFile) as { tags?: unknown };
      for (const tag of uniqueStrings(tags)) generalTags.add(tagSlug(tag));
    } catch {
      // check:content reports a cascade that cannot be read.
    }
  }
  return generalTags;
}

function countDescendants(page: KbPage): number {
  return page.children.reduce((count, child) => count + 1 + countDescendants(child), 0);
}

const tagSlugs = new WeakMap<KbPage, Set<string>>();

// Every page is compared with every other page, so the slugs are kept.
function getTagSlugs(page: KbPage) {
  let slugs = tagSlugs.get(page);
  if (!slugs) {
    slugs = new Set(page.tags.map(tagSlug));
    tagSlugs.set(page, slugs);
  }
  return slugs;
}

function getSharedTags(a: KbPage, b: KbPage) {
  const tags = getTagSlugs(a);
  return [...getTagSlugs(b)].filter((tag) => tags.has(tag));
}

// Pages that share a tag which says more than the section they are in, most
// shared tags first, followed by pages of the same small section without a
// shared tag. A large section is left out: only a random few of its pages would fit.
export function getRelatedPages(page: KbPage, limit = 4) {
  const general = getGeneralTags();
  const siblings = (page.parentUrl && page.parentUrl !== "/" ? urlMap?.get(page.parentUrl)?.children : null) ?? [];
  const smallSection = new Set(siblings.length <= connectionLimit + 1 ? siblings : []);

  return getPages()
    .filter((candidate) => candidate.url !== page.url && candidate.frontmatter.hidden !== true)
    .map((candidate) => {
      const shared = getSharedTags(page, candidate);
      return {
        page: candidate,
        sharedTags: shared.length,
        specificTags: shared.filter((tag) => !general.has(tag)).length,
        sameSection: candidate.section === page.section
      };
    })
    .filter(
      ({ page: candidate, sharedTags, specificTags }) =>
        specificTags > 0 || (sharedTags === 0 && smallSection.has(candidate))
    )
    .sort(
      (a, b) =>
        b.specificTags - a.specificTags ||
        Number(b.sameSection) - Number(a.sameSection) ||
        sortPages(a.page, b.page)
    )
    .slice(0, limit)
    .map(({ page: candidate, sharedTags }) => ({ page: candidate, sharedTags }));
}

export function getPageConnections(page: KbPage, limit = connectionLimit): PageConnection[] {
  getPages();
  const candidates = new Map<string, PageConnection>();
  const kindOrder = new Map<PageConnection["kind"], number>([
    ["reference", 0],
    ["referenced-by", 1],
    ["child", 2],
    ["parent", 3],
    ["related", 4]
  ]);

  const add = (
    candidate: KbPage | undefined,
    kind: PageConnection["kind"],
    reason: string,
    score: number
  ) => {
    if (!candidate || candidate.url === page.url || candidate.frontmatter.hidden === true) return;
    const existing = candidates.get(candidate.url);
    if (!existing || score > existing.score) {
      candidates.set(candidate.url, { page: candidate, kind, reason, score });
    }
  };

  for (const edge of contentGraph?.outgoing.get(page.url) ?? []) {
    add(urlMap?.get(edge.toUrl), "reference", "Explicit reference", 100);
  }
  for (const edge of contentGraph?.incoming.get(page.url) ?? []) {
    add(urlMap?.get(edge.fromUrl), "referenced-by", "References this note", 90);
  }

  if (page.parentUrl && page.parentUrl !== "/") {
    add(urlMap?.get(page.parentUrl), "parent", "Parent section", 70);
  }
  for (const child of page.children) {
    add(child, "child", "Child note", 65);
  }

  for (const { page: related, sharedTags } of getRelatedPages(page, Math.max(limit * 2, 12))) {
    if (sharedTags > 0) add(related, "related", "Shared tags", 20 + sharedTags);
    else add(related, "related", "Same section", 10);
  }

  return [...candidates.values()]
    .sort(
      (a, b) =>
        b.score - a.score ||
        (kindOrder.get(a.kind) ?? 99) - (kindOrder.get(b.kind) ?? 99) ||
        sortPages(a.page, b.page)
    )
    .slice(0, Math.max(1, limit));
}

export function getContentGraphSummary() {
  getPages();
  return contentGraph?.summary ?? {
    pages: 0,
    referenceCount: 0,
    uniqueReferenceCount: 0,
    pagesWithOutgoing: 0,
    pagesWithIncoming: 0,
    isolatedPages: 0,
    brokenLinks: 0,
    missingAnchors: 0,
    brokenAssets: 0,
    externalLinks: 0,
    protocolLinks: 0
  };
}

export function getPageNeighbors(page: KbPage) {
  getPages();
  const siblings = (page.parentUrl ? urlMap?.get(page.parentUrl)?.children : getRootSections()) ?? [];
  const visible = siblings.filter((item) => item.frontmatter.hidden !== true).sort(sortPages);
  const index = visible.findIndex((item) => item.url === page.url);

  return {
    previous: index > 0 ? visible[index - 1] : undefined,
    next: index >= 0 && index < visible.length - 1 ? visible[index + 1] : undefined
  };
}

export function renderPage(page: KbPage) {
  const prepared = preprocessShortcodes(page.body, page);
  return md.render(prepared);
}

// Whether the description has a word that neither the rendered body nor the
// title contains. Only then does indexing it help a search; most bodies open with
// the same sentence, and excerpts would show it twice.
export function descriptionAddsWords(page: KbPage, html: string) {
  const words = (value: string) => value.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  const known = new Set(words(`${page.title} ${html.replace(/<[^>]*>|&[#\w]+;/g, " ")}`));
  return words(page.description).some((word) => !known.has(word));
}

export function renderInlineMarkdown(source: string) {
  return md.renderInline(source);
}

export function tagSlug(tag: string) {
  return tagKey(canonicalTag(tag));
}

export function sortPages(a: KbPage, b: KbPage) {
  if (a.weight !== b.weight) return a.weight - b.weight;
  return pageCollator.compare(a.title, b.title) || pageCollator.compare(a.url, b.url);
}

function toKbPage(record: ContentRecord): KbPage {
  const frontmatter = record.effectiveFrontmatter;
  const title = normalizeTitle(frontmatter.title) || titleFromSlug(record.slug || "Knowledge Base");
  return {
    file: record.file,
    relativeFile: record.relativeFile,
    sourceDir: record.sourceDir,
    slug: record.slug,
    url: record.url,
    title,
    description: String(frontmatter.description ?? ""),
    body: record.body,
    frontmatter,
    weight: normalizeWeight(frontmatter.weight),
    date: normalizeDate(frontmatter.date),
    lastReviewed: normalizeDate(frontmatter.lastReviewed),
    status: normalizeStatus(frontmatter.status),
    platforms: uniqueStrings(frontmatter.platforms),
    metadataErrors: record.metadataErrors,
    tags: [...new Set(uniqueStrings(frontmatter.tags).map(canonicalTag))],
    metadataProvenance: record.metadataProvenance,
    parentUrl: record.parentUrl,
    section: record.section,
    children: [],
    breadcrumbs: []
  };
}

function preprocessShortcodes(source: string, page: KbPage) {
  return replaceShortcodes(source, (shortcode) => {
    if (shortcode.problem) throw new Error(`${pageSource(page)}: ${shortcode.problem}`);
    if (shortcode.name === "ref") return renderRef(shortcode.target, page);
    // Every other shortcode is a raw HTML block. Markdown only ends such a block
    // at a blank line, so without one the text after it would not be parsed. The
    // blank lines repeat the indentation and quote markers of the shortcode's
    // line, so the block stays in the list item or quote it is written in.
    const line = source.slice(0, shortcode.start).split("\n").at(-1) ?? "";
    const prefix = line.match(/^(?:[ \t>]|(?:[-*+]|\d+[.)])[ \t])*/)?.[0] ?? "";
    const blank = `\n${prefix.replace(/[^ \t>]/g, " ")}`.repeat(2);
    return `${line === prefix ? "" : blank}${renderBlock(shortcode, page)}${blank}`;
  });
}

function renderBlock({ name, args, attrs }: Shortcode, page: KbPage) {
  switch (name) {
    // Notices open and close as separate blocks, so their body stays Markdown.
    case "notice":
      return `<aside class="notice notice-${escapeAttr(args)}">`;
    case "/notice":
      return "</aside>";
    case "children":
      return renderChildren(page, attrs);
    case "resources":
    case "attachments":
      return renderResources(page, attrs);
    case "youtube":
      return `<div class="video-embed"><iframe src="https://www.youtube-nocookie.com/embed/${escapeAttr(
        args
      )}" title="YouTube video" loading="lazy" referrerpolicy="strict-origin-when-cross-origin" allowfullscreen></iframe></div>`;
    case "gist":
      return renderGist(args);
    default:
      throw new Error(`${pageSource(page)}: no renderer for shortcode ${name}`);
  }
}

function renderGist(value: string) {
  const reference = parseGistReference(value);
  if (!reference) {
    return '<p class="gist-embed gist-embed-invalid">Invalid GitHub Gist reference.</p>';
  }

  const href = `https://gist.github.com/${reference.owner}/${reference.gistId}`;
  return `<p class="gist-embed"><a href="${escapeAttr(href)}" rel="noreferrer">View GitHub Gist</a></p>`;
}

function renderChildren(page: KbPage, attrs: Record<string, string>) {
  const depth = Number(attrs.depth ?? 1);
  const withDescription = attrs.description === "true";
  const children = visibleChildren(page);

  if (!children.length) return "";

  const renderLevel = (items: KbPage[], level: number): string => {
    const entries = items
      .map((child) => {
        const nested =
          level < depth && child.children.length
              ? renderLevel(
                visibleChildren(child),
                level + 1
              )
            : "";
        const description =
          withDescription && child.description
            ? `<p>${escapeHtml(child.description)}</p>`
            : "";
        return `<li><a href="${child.url}"><span>${escapeHtml(
          child.title
        )}</span>${description}</a>${nested}</li>`;
      })
      .join("");

    return `<ul class="children-list">${entries}</ul>`;
  };

  return renderLevel(children, 1);
}

function countLeafPage(page: KbPage): number {
  const children = visibleChildren(page);
  if (!children.length) return 1;
  return children.reduce((count, child) => count + countLeafPage(child), 0);
}

function visibleChildren(page: KbPage) {
  return page.children.filter((child) => child.frontmatter.hidden !== true);
}

function renderResources(page: KbPage, attrs: Record<string, string>) {
  const pageDir = path.join(contentRoot, page.sourceDir);
  const directory = resourceDirectory(attrs.directory);
  const files = listResourceFiles(pageDir, attrs);

  if (!files.length) return "";

  const title = attrs.title ?? "Resources";
  const items = files
    .map((name) => {
      const absolute = path.join(pageDir, "files", directory, name);
      const size = Math.ceil(fs.statSync(absolute).size / 1024);
      const hrefParts = [
        page.url,
        "files/",
        directory ? `${directory}/` : "",
        encodeURIComponent(name)
      ];
      const href = hrefParts.join("");
      return `<li><a href="${href}">${escapeHtml(name)}</a><span>${size} KB</span></li>`;
    })
    .join("");

  return `<section class="resources"><h2>${escapeHtml(title)}</h2><ul>${items}</ul></section>`;
}

function renderRef(target: string, page: KbPage) {
  getPages();
  const resolved = refIndex ? resolveRef(target, page, refIndex) : null;
  if (!resolved?.page) {
    throw new Error(`${pageSource(page)}: unresolved ref "${target}"`);
  }

  return refHref(target, resolved.page);
}

// Names the page in build errors.
function pageSource(page: KbPage) {
  return page.relativeFile || page.url || "page";
}

function buildBreadcrumbs(page: KbPage, byUrl: Map<string, KbPage>) {
  const items: KbPage[] = [];
  let current = page.parentUrl ? byUrl.get(page.parentUrl) : null;
  while (current) {
    items.unshift(current);
    current = current.parentUrl ? byUrl.get(current.parentUrl) : null;
  }
  return items;
}

function titleFromSlug(slug: string) {
  return slug
    .split("/")
    .filter(Boolean)
    .pop()
    ?.replace(/[-_]+/g, " ")
    .replace(/\b\w/g, (character) => character.toUpperCase()) ?? "Knowledge Base";
}

function normalizeTitle(value: unknown) {
  return String(value ?? "").trim();
}

function normalizeStatus(value: unknown): KbPage["status"] {
  const status = String(value ?? "").trim().toLowerCase();
  return status === "active" || status === "deprecated" || status === "archived"
    ? status
    : undefined;
}

function escapeHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function escapeAttr(value: string) {
  return escapeHtml(value).replace(/'/g, "&#39;");
}
