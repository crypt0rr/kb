/** Pages with at least this many headings get a contents list. */
export const CONTENTS_MIN_HEADINGS = 8;

const headingPattern = /<h([1-6])\b([^>]*)>([\s\S]*?)<\/h\1>/gi;

/**
 * The headings of a rendered page that a link can point to, in order. `text` is
 * plain text with its HTML entities still escaped, and `depth` is 0 for the
 * highest heading level on the page, 1 for the next level that is used, and so on.
 *
 * Reads the rendered HTML instead of the Markdown, so every id is one that is
 * really on the page.
 */
export function collectHeadings(html) {
  const found = [];
  for (const [, level, attributes, inner] of String(html).matchAll(headingPattern)) {
    const id = attributes.match(/\sid="([^"]+)"/)?.[1];
    const text = headingText(inner);
    if (id && text) found.push({ id, text, level: Number(level) });
  }

  const levels = [...new Set(found.map(({ level }) => level))].sort((a, b) => a - b);
  return found.map(({ id, text, level }) => ({ id, text, depth: levels.indexOf(level) }));
}

/** The headings for the contents list, or none when the page is short. */
export function contentsList(html) {
  const headings = collectHeadings(html);
  return headings.length >= CONTENTS_MIN_HEADINGS ? headings : [];
}

/**
 * Removes the first paragraph when it says the same as the description, which
 * the page header already shows. A paragraph with a link or an image stays,
 * because the description does not have those.
 */
export function dropRepeatedDescription(html, description) {
  const match = String(html).match(/^(\s*(?:<hr\b[^>]*>\s*)?)<p>([\s\S]*?)<\/p>\s*/);
  if (!match || /<(?:a|img)\b/i.test(match[2])) return html;

  const wanted = words(escapeHtml(description));
  if (!wanted || words(match[2]) !== wanted) return html;
  return match[1] + html.slice(match[0].length);
}

// The words of rendered HTML, without markup, punctuation and case.
function words(html) {
  const text = String(html ?? "").replace(/<[^>]*>|&[#\w]+;/g, " ").toLowerCase();
  return (text.match(/[\p{L}\p{N}]+/gu) ?? []).join(" ");
}

function headingText(inner) {
  return inner
    // The "#" that links to a heading which already has a link in it.
    .replace(/<a class="heading-permalink"[\s\S]*?<\/a>/g, "")
    .replace(/<img\b[^>]*?\salt="([^"]*)"[^>]*>/g, "$1")
    .replace(/<[^>]*>/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}
