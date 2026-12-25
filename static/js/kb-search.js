// Pure search helpers shared by kb-app.js and the unit tests. Nothing here
// touches the DOM or Pagefind, so the request and markup rules can be tested
// in Node.

export const MAX_RESULTS = 12;

// Returns the Pagefind arguments for the current query and filters, or null
// when there is nothing to search. An empty query with a section or tag filter
// becomes a filter-only search (term null), which lists every matching page.
export function buildSearchRequest({ query = "", section = "", tag = "" } = {}) {
  const term = String(query ?? "").trim().toLowerCase();
  const filters = {};
  if (section) filters.section = section;
  if (tag) filters.tag = tag;
  const hasFilters = Object.keys(filters).length > 0;

  if (!term && !hasFilters) return null;
  return { term: term || null, options: hasFilters ? { filters } : undefined };
}

// Resolves a ?tag= value to a tag filter option ({ value, slug }): the exact
// label first, then the /tags/<slug>/ slug, then a label that differs only in
// case. Returns "" when no option matches.
export function resolveTagOption(options, wanted) {
  const value = String(wanted ?? "").trim();
  if (!value) return "";
  const lower = value.toLowerCase();
  const match =
    options.find((option) => option.value === value) ??
    options.find((option) => option.slug === lower) ??
    options.find((option) => option.value.toLowerCase() === lower);
  return match?.value ?? "";
}

export function formatResultCount(shown, total) {
  const noun = total === 1 ? "result" : "results";
  return shown < total ? `showing ${shown} of ${total} ${noun}` : `${total} ${noun}`;
}

// Renders the loaded result data; total is the full match count, which may be
// larger than the number of results shown.
export function renderSearchResults(results, total = results.length) {
  if (!results.length) return '<p class="search-status" role="status">no results</p>';

  return `<p class="search-status" role="status">${formatResultCount(results.length, total)}</p>${results
    .map(
      (result) => `<a href="${escapeAttr(result.url)}">
            <strong>${escapeHtml(result.meta?.title || result.url)}</strong>
            ${result.meta?.section ? `<small>${escapeHtml(result.meta.section)}</small>` : ""}
            <p>${sanitizePagefindExcerpt(result.excerpt || result.url)}</p>
          </a>`
    )
    .join("")}`;
}

export function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function escapeAttr(value) {
  return escapeHtml(value).replace(/'/g, "&#39;");
}

// Pagefind already escapes < and > in excerpts. Escaping everything again is a
// safety net; afterwards the marks and the entities Pagefind wrote are restored.
// The marks go first, so a literal <mark> in the page text stays text.
export function sanitizePagefindExcerpt(value) {
  return escapeHtml(value)
    .replaceAll("&lt;mark&gt;", "<mark>")
    .replaceAll("&lt;/mark&gt;", "</mark>")
    .replaceAll("&amp;lt;", "&lt;")
    .replaceAll("&amp;gt;", "&gt;");
}
