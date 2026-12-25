import MarkdownIt from "markdown-it";

const markdown = new MarkdownIt({ html: true });
const tagStart = /<!--(?:-?>|[\s\S]*?(?:--!?>|$))|<(\/?)([a-z][^\s/>]*)/gi;
const attribute = /[\s/]*(?:(>)|([^\s/>][^\s/>=]*)(?:\s*=\s*(?:"([^"]*)("?)|'([^']*)('?)|([^\s>]*)))?)/y;
const entity = /&(?:#(?:x[0-9a-f]+|\d+);?|[a-z][a-z0-9]*;)/gi;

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
