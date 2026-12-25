import { comment, htmlElements, htmlTags } from "./raw-html.mjs";

// Comments, code, and tags with their attribute values.
const notText = new RegExp(
  `${comment.source}|<(?<code>pre|code)\\b[\\s\\S]*?</\\k<code>>|</?[a-z](?:"[^"]*"|'[^']*'|[^"'>])*>`,
  "gi"
);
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
  const unknown = new Set(
    htmlTags(html)
      .map(({ name }) => name)
      .filter((name) => !htmlElements.has(name))
  );
  const text = String(html)
    .replace(notText, (...match) => (match.at(-1).code ? "_" : " "))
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
