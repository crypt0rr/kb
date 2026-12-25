import { collectMarkdownTargets } from "./content-graph.mjs";
import { isPageElement } from "./raw-html.mjs";

/**
 * The deployed CSP (`public/_headers`) only allows same-origin media
 * (`img-src 'self' data:`, `media-src 'self'`), so a page that embeds an
 * absolute or protocol-relative source renders a broken image or player.
 */
export const EXTERNAL_MEDIA_HINT =
  "the site CSP only allows same-origin media (img-src/media-src 'self'), so browsers block it; " +
  "download the file into the page's images/ directory and reference it relatively";

/** Build the check:content message for one collected source. */
export function describeExternalSource({ value }) {
  return `external media source ${value}; ${EXTERNAL_MEDIA_HINT}`;
}

// A sentinel origin: anything that resolves elsewhere is another origin to the CSP.
const pageUrl = new URL("https://same-origin.invalid/section/page/");

/**
 * Resolve the value like a browser does on a site page. This also catches
 * forms such as `\\host/a.png` or `http:host/a.png` that browsers treat as
 * absolute URLs.
 */
export function isExternalSource(value) {
  let url;
  try {
    url = new URL(String(value ?? "").trim(), pageUrl);
  } catch {
    return false;
  }
  return (url.protocol === "http:" || url.protocol === "https:") && url.origin !== pageUrl.origin;
}

/**
 * Find Markdown images and raw HTML src/srcset/poster values that point to
 * another origin. Code blocks are ignored because targets come from the
 * Markdown token stream; pass them when they are already collected. The raw HTML
 * check reports elements that a page may not contain, such as an iframe.
 */
export function collectExternalMediaSources(source, targets = collectMarkdownTargets(source)) {
  return targets
    .filter(({ element = "img" }) => isPageElement(element))
    .filter((target) => target.kind === "asset" && isExternalSource(target.value))
    .map(({ value, line, attribute, element }) => ({
      value: String(value).trim(),
      line,
      attribute: attribute ?? "image",
      element: element ?? "img"
    }));
}
