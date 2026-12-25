import fs from "node:fs";
import path from "node:path";
import MarkdownIt from "markdown-it";
import { isPrivateContentPath } from "./content-paths.mjs";

/**
 * Single source of truth for the shortcode syntax.
 *
 * The renderer, the anchors, the content graph and check:content all read
 * shortcodes from here, so a shortcode that passes the check is one the page
 * renders.
 */

const safeSegmentPattern = /^[A-Za-z0-9_-]+$/;
const attributeList = /^(?:[\w-]+\s*=\s*"[^"]*"\s*)*\/?$/;
const opener = /\{\{[%<]/g;
// Quoted values may contain braces and closing delimiters.
const syntax = /\{\{[%<]\s*(\/?[\w-]*)(?:((?:"[^"\n]*"|[^"])*?)([%>])\}\})?/y;
const closers = { "%": "%", "<": ">" };
// The arguments the renderer accepts per shortcode, and the form to suggest.
const forms = {
  "%": {
    notice: [safeSegmentPattern, "{{% notice info %}}"],
    "/notice": [/^$/, "{{% /notice %}}"],
    children: [attributeList, '{{% children depth="1" %}}'],
    resources: [attributeList, '{{% resources pattern=".*(zip)" %}}'],
    attachments: [attributeList, '{{% attachments pattern=".*(zip)" %}}']
  },
  "<": {
    ref: [/^"?[^"%>}]+"?$/, '{{< ref "path/to/page" >}}'],
    youtube: [/^[^>\s]+$/, "{{< youtube ID >}}"],
    gist: [/^[^>\s]+\s+[^>\s]+$/, "{{< gist user id >}}"]
  }
};
const markdown = new MarkdownIt({ html: true });

/**
 * List the shortcodes of a page body, except those Markdown shows as code.
 *
 * Every `{{%` or `{{<` outside code counts. `problem` says why the renderer
 * cannot expand one, so nothing is dropped silently. `attrs` holds the
 * `name="value"` arguments and `target` the page a `ref` points to.
 */
export function findShortcodes(source) {
  const text = String(source);
  const starts = [...text.matchAll(opener)].map((match) => match.index);
  if (!starts.length) return [];

  const inCode = codeOpeners(text);
  const shortcodes = [];
  let position = 0;
  starts.forEach((start, index) => {
    if (start < position || inCode.has(index)) return;
    const shortcode = parseShortcode(text, start);
    position = shortcode.end;
    shortcodes.push(shortcode);
  });
  return shortcodes;
}

/**
 * Replace every shortcode outside code with the result of `replace(shortcode)`.
 */
export function replaceShortcodes(source, replace) {
  const text = String(source);
  let output = "";
  let position = 0;
  for (const shortcode of findShortcodes(text)) {
    output += text.slice(position, shortcode.start) + replace(shortcode);
    position = shortcode.end;
  }
  return output + text.slice(position);
}

function parseShortcode(text, start) {
  syntax.lastIndex = start;
  const [match, name, rawArgs = "", closer] = syntax.exec(text);
  const delimiter = text[start + 2];
  const form = Object.hasOwn(forms[delimiter], name) ? forms[delimiter][name] : null;
  const args = rawArgs.trim();
  const shortcode = {
    start,
    end: start + match.length,
    line: text.slice(0, start).split("\n").length,
    name,
    args,
    attrs: parseAttrs(args),
    target: args.replace(/^"|"$/g, "").trim(),
    problem: ""
  };

  if (!form || closer !== closers[delimiter] || !form[0].test(args)) {
    const snippet = (closer ? match : text.slice(start)).split("\n")[0].slice(0, 80);
    shortcode.problem = form
      ? `cannot parse shortcode ${snippet}; use the form ${form[1]}`
      : `unsupported shortcode ${snippet}`;
    // Only step over the opener, so shortcodes after a broken one are still found.
    shortcode.end = start + 3;
  }
  return shortcode;
}

// Which openers end up in fenced, indented or inline code. Markdown itself
// decides: each opener becomes a numbered marker that is looked up in the tokens.
function codeOpeners(text) {
  const inCode = new Set();
  let count = 0;
  const marked = text.replace(opener, () => `\uFDD0${count++}\uFDD0`);
  const visit = (tokens) => {
    for (const token of tokens) {
      if (["fence", "code_block", "code_inline"].includes(token.type)) {
        for (const [, index] of token.content.matchAll(/\uFDD0(\d+)\uFDD0/g)) inCode.add(Number(index));
      }
      if (token.children) visit(token.children);
    }
  };
  visit(markdown.parse(marked, {}));
  return inCode;
}

function parseAttrs(args) {
  return Object.fromEntries(
    [...args.matchAll(/([\w-]+)\s*=\s*"([^"]*)"/g)].map(([, name, value]) => [name, value])
  );
}

/**
 * The directory below `files/` a resources shortcode lists; it cannot leave it.
 */
export function resourceDirectory(value) {
  return String(value ?? "")
    .split(/[\\/]/)
    .filter((part) => part && part !== "." && part !== "..")
    .join("/");
}

/**
 * The file names a resources shortcode with these attributes lists. The check
 * uses it too, so it reports exactly the shortcodes that would render nothing.
 */
export function listResourceFiles(pageDir, { directory, pattern } = {}) {
  const filesDir = path.join(pageDir, "files", resourceDirectory(directory));
  if (!fs.existsSync(filesDir)) return [];

  const regex = pattern ? new RegExp(pattern) : null;
  return fs
    .readdirSync(filesDir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && !isPrivateContentPath(entry.name))
    .map((entry) => entry.name)
    .filter((name) => !regex || regex.test(name))
    .sort((a, b) => a.localeCompare(b));
}

export function isValidYoutubeId(value) {
  return safeSegmentPattern.test(String(value).trim());
}

export function parseGistReference(value) {
  const parts = String(value).trim().split(/\s+/).filter(Boolean);
  if (parts.length !== 2 || parts.some((part) => !safeSegmentPattern.test(part))) {
    return null;
  }

  return { owner: parts[0], gistId: parts[1] };
}
