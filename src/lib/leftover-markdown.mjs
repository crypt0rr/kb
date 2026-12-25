// The elements an article may contain; check:content reads this list too. Browsers
// hide the name of any other element, so a placeholder such as <vm> outside code
// disappears from the text.
export const htmlElements = new Set(
  (
    "a abbr aside audio b blockquote br caption code col colgroup dd del details div dl dt em " +
    "figcaption figure h1 h2 h3 h4 h5 h6 hr i iframe img ins kbd li mark ol p picture pre q s samp " +
    "section small source span strong sub summary sup table tbody td tfoot th thead tr u ul var video wbr"
  ).split(" ")
);
const tag = /<\/?([a-z][^\s>/]*)(?:"[^"]*"|'[^']*'|[^"'>])*>/gi;
const textRules = [
  ["raw Markdown link", /\[[^\]]*\]\(/],
  ["stray backtick", /`/],
  ["emoji code", /(?<![\w:]):[a-z][a-z0-9_+-]*:(?![\w:])/],
  ["task list marker", /\[[ xX]\]/],
  ["leftover shortcode", /\{\{(?:%|&lt;)/]
];

/**
 * Describe Markdown that a rendered article still shows as text, or that made
 * text disappear. Code, comments and attribute values are ignored.
 */
export function findLeftoverMarkdown(html) {
  const unknown = new Set();
  const text = String(html)
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(pre|code)\b[\s\S]*?<\/\1>/gi, "_")
    .replace(tag, (_match, name) => {
      if (!htmlElements.has(name.toLowerCase())) unknown.add(name.toLowerCase());
      return " ";
    })
    .replace(/\s+/g, " ");

  const findings = [...unknown].map((name) => `unknown HTML element <${name}>`);
  for (const [label, pattern] of textRules) {
    const match = text.match(pattern);
    if (!match) continue;
    const excerpt = text.slice(Math.max(0, match.index - 30), match.index + 50).trim();
    findings.push(`${label} (${excerpt})`);
  }
  return findings;
}
