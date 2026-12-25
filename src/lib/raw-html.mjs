import MarkdownIt from "markdown-it";
import { htmlElements } from "./leftover-markdown.mjs";
import { replaceShortcodes } from "./shortcodes.mjs";

// The site has shortcodes for the embeds it supports.
const elementHints = {
  iframe: "use the {{< youtube ID >}} shortcode for YouTube videos and link to anything else",
  script: "use the {{< gist user id >}} shortcode for gists and link to anything else"
};
const urlAttributes = new Set(["href", "src", "srcset", "poster", "cite"]);
// Stands for a shortcode that renders as a block.
const blockMarker = "\uFDD1";
const markdown = new MarkdownIt({ html: true });
const tagStart = /<!--(?:-?>|[\s\S]*?(?:--!?>|$))|<(\/?)([a-z][^\s/>]*)/gi;
const attribute = /[\s/]*(?:(>)|([^\s/>][^\s/>=]*)(?:\s*=\s*(?:"([^"]*)("?)|'([^']*)('?)|([^\s>]*)))?)/y;
const entity = /&(?:#(?:x[0-9a-f]+|\d+);?|[a-z][a-z0-9]*;)/gi;

/**
 * Whether a page may write this element itself. An article may also contain an
 * iframe, but only from the youtube shortcode.
 */
export function isPageElement(name) {
  return name !== "iframe" && htmlElements.has(name);
}

/**
 * Find raw HTML in a page body that must not reach the site: elements that are
 * not on the list, such as a script or a redirect, event handlers and
 * javascript: URLs. Code is ignored because Markdown decides what raw HTML is.
 */
export function findRawHtmlProblems(source) {
  const text = String(source);
  const prepared = replaceShortcodes(text, ({ name, start, end }) => {
    const lineBreaks = text.slice(start, end).replace(/[^\n]+/g, "");
    return `${name === "ref" ? "" : blockMarker}${lineBreaks}`;
  });
  const problems = [];

  for (const { token, line: firstLine } of locateTokens(markdown.parse(prepared, {}))) {
    if (token.type !== "html_block" && token.type !== "html_inline") continue;
    for (const { name, end, attributes, closed, line } of htmlTags(token.content)) {
      for (const problem of tagProblems(name, end, attributes, closed)) {
        problems.push({ line: firstLine + line, message: `raw HTML <${end ? "/" : ""}${name}> ${problem}` });
      }
    }
  }
  return problems;
}

function tagProblems(name, end, attributes, closed) {
  if (!end && !isPageElement(name)) {
    const hint =
      elementHints[name] ?? `write a placeholder as inline code or as &lt;${name}&gt;`;
    return [`is not allowed in a page; ${hint}`];
  }
  // The rest of the page would end up inside the tag, or the other way around.
  if (!closed) return ["is not closed with >"];
  if (attributes.some((attribute) => attribute.join("").includes(blockMarker))) {
    return ["has a shortcode in a tag"];
  }
  return attributes.flatMap(([attribute, value]) => {
    if (attribute.startsWith("on")) {
      return [`has the event handler ${attribute}, which the site CSP blocks`];
    }
    return urlAttributes.has(attribute) && isScriptUrl(value)
      ? [`has a javascript: URL in ${attribute}, which the site CSP blocks`]
      : [];
  });
}

function isScriptUrl(value) {
  try {
    return new URL(value).protocol === "javascript:";
  } catch {
    return false;
  }
}

/**
 * List the tags in a piece of raw HTML. Tags and attributes are split the way a
 * browser does, so text, comments and quoted values never look like a tag, and
 * odd quoting cannot hide one. `closed` is false when the piece ends inside the
 * tag, and `line` counts from 0.
 */
export function htmlTags(html) {
  const text = String(html);
  const tags = [];
  let line = 0;
  let position = 0;

  tagStart.lastIndex = 0;
  for (let start; (start = tagStart.exec(text)); ) {
    if (!start[2]) continue;
    line += text.slice(position, start.index).split("\n").length - 1;
    position = start.index;
    const tag = {
      name: start[2].toLowerCase(),
      end: start[1] === "/",
      attributes: [],
      closed: false,
      line
    };
    attribute.lastIndex = tagStart.lastIndex;
    for (let match; !tag.closed && (match = attribute.exec(text)); ) {
      const [, close, name, double, doubleEnd, single, singleEnd, bare] = match;
      if (doubleEnd === "" || singleEnd === "") break;
      if (close) tag.closed = true;
      else tag.attributes.push([name.toLowerCase(), decodeEntities(double ?? single ?? bare)]);
    }
    if (tag.closed) tagStart.lastIndex = attribute.lastIndex;
    tags.push(tag);
  }
  return tags;
}

/**
 * Walk parsed Markdown, inline tokens included, with the line each token is on.
 */
export function* locateTokens(tokens) {
  let line = 1;
  for (const token of tokens) {
    // Inline tokens inside table cells have no map; use the enclosing row's line.
    if (token.map) line = token.map[0] + 1;
    yield { token, line };

    let childLine = line;
    for (const child of token.children ?? []) {
      yield { token: child, line: childLine };
      if (child.type === "softbreak" || child.type === "hardbreak") childLine += 1;
      if (child.type === "html_inline") childLine += child.content.split("\n").length - 1;
    }
  }
}

function decodeEntities(value) {
  return value?.replace(entity, (match) =>
    markdown.utils.unescapeAll(match.endsWith(";") ? match : `${match};`)
  );
}
