import MarkdownIt from "markdown-it";
import { expandShortcodes } from "./shortcodes.mjs";

// The elements an article may contain. Browsers hide the name of any other
// element, so a placeholder such as <vm> outside code disappears from the text.
export const htmlElements = new Set(
  (
    "a abbr aside audio b blockquote br caption code col colgroup dd del details div dl dt em " +
    "figcaption figure h1 h2 h3 h4 h5 h6 hr i iframe img ins kbd li mark ol p picture pre q s samp " +
    "section small source span strong sub summary sup table tbody td tfoot th thead tr u ul var video wbr"
  ).split(" ")
);
// The site has shortcodes for the embeds it supports.
const elementHints = {
  iframe: "use the {{< youtube ID >}} shortcode for YouTube videos and link to anything else",
  script: "use the {{< gist user id >}} shortcode for gists and link to anything else"
};
const urlAttributes = new Set(["href", "src", "srcset", "poster", "cite"]);
// What the checks parse instead of a rendered shortcode. No page can have the
// address, because names that start with a dot are private.
export const refPlaceholder = "/.ref/";
const blockMarker = "\uFDD1";
const markdown = new MarkdownIt({ html: true });
// markdown-it only knows the lines of a block, so inline tokens also remember
// where in the block they start.
markdown.inline.State = class extends markdown.inline.State {
  push(...args) {
    return Object.assign(super.push(...args), { position: this.pos });
  }
};
// What a browser reads as a comment: besides <!-- --> also <?x>, <!x> and </ x>,
// which end at the first ">".
export const comment = /<!--(?:-?>|[\s\S]*?(?:--!?>|(?<unclosed>$)))|<(?<bogus>[!?]|\/(?![a-z]))[^>]*>?/i;
const tagStart = new RegExp(`${comment.source}|<(?<slash>/?)(?<name>[a-z][^\\s/>]*)`, "gi");
const attribute = /[\s/]*(?:(>)|([^\s/>][^\s/>=]*)(?:\s*=\s*(?:"([^"]*)("?)|'([^']*)('?)|([^\s>]*)))?)/y;
const entity = /&(?:#(?:x([0-9a-f]+)|(\d+));?|[a-z][a-z0-9]*;)/gi;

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
  const problems = [];

  for (const { token, lineAt } of pageTokens(source)) {
    if (token.type !== "html_block" && token.type !== "html_inline") continue;
    for (const { name, end, attributes, closed, line } of htmlTags(token.content)) {
      for (const problem of tagProblems(name, end, attributes, closed)) {
        const tag = name === "!--" ? "comment <!--" : `<${end ? "/" : ""}${name}>`;
        problems.push({ line: lineAt(line), message: `raw HTML ${tag} ${problem}` });
      }
    }
  }
  return problems;
}

function tagProblems(name, end, attributes, closed) {
  if (name === "!--") return ["is not closed, so it hides the rest of the page"];
  if (/^[?!/]/.test(name)) {
    return ["is not allowed in a page; browsers hide the text in it, so write it as inline code"];
  }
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
 * tag, and `line` counts from 0. A comment is only listed when it is not closed,
 * as `!--`, or not written as one, such as `<?x>`, as `?`, `!` or `/`.
 */
export function htmlTags(html) {
  const text = String(html);
  const tags = [];
  let line = 0;
  let position = 0;

  tagStart.lastIndex = 0;
  for (let start; (start = tagStart.exec(text)); ) {
    const { unclosed, bogus = unclosed === "" ? "!--" : "", slash, name = bogus } = start.groups;
    if (!name) continue;
    line += text.slice(position, start.index).split("\n").length - 1;
    position = start.index;
    const tag = {
      name: name.toLowerCase(),
      end: slash === "/",
      attributes: [],
      closed: false,
      line
    };
    tags.push(tag);
    if (bogus) continue;
    attribute.lastIndex = tagStart.lastIndex;
    for (let match; !tag.closed && (match = attribute.exec(text)); ) {
      const [, close, name, double, doubleEnd, single, singleEnd, bare] = match;
      if (doubleEnd === "" || singleEnd === "") break;
      if (close) tag.closed = true;
      else tag.attributes.push([name.toLowerCase(), decodeEntities(double ?? single ?? bare)]);
    }
    if (tag.closed) tagStart.lastIndex = attribute.lastIndex;
  }
  return tags;
}

/**
 * Parse a page body like the renderer does and walk its tokens, inline tokens
 * included. `lineAt(n)` is the line in the body of the n-th line of a token.
 */
export function* pageTokens(source) {
  const { text, lines } = expandShortcodes(source, ({ name }) =>
    name === "ref" ? refPlaceholder : `<div>${blockMarker}</div>`
  );
  let first = 0;

  for (const token of markdown.parse(text, {})) {
    // Inline tokens inside table cells have no map; use the enclosing row's line.
    if (token.map) first = token.map[0];
    const start = first;
    yield { token, lineAt: (line = 0) => lines[start + line] };

    for (const child of token.children ?? []) {
      yield {
        token: child,
        lineAt: (line = 0) =>
          lines[start + token.content.slice(0, child.position).split("\n").length - 1 + line]
      };
    }
  }
}

function decodeEntities(value) {
  return value?.replace(entity, (match, hex, decimal) => {
    if (!hex && !decimal) return markdown.utils.unescapeAll(match);
    // markdown-it skips numbers that browsers do decode, such as control characters.
    const code = hex ? Number.parseInt(hex, 16) : Number(decimal);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "\uFFFD";
  });
}
