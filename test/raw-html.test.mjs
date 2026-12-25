import assert from "node:assert/strict";
import test from "node:test";
import { findRawHtmlProblems, htmlTags } from "../src/lib/raw-html.mjs";

test("splits raw HTML into tags and attributes like a browser", () => {
  const summary = (html) =>
    htmlTags(html).map(({ name, end, attributes }) => [end ? `/${name}` : name, ...attributes.flat()]);

  assert.deepEqual(summary('<A HREF="x?a=1&amp;b=2" data-id=\'y\' Title=z disabled>text</a >'), [
    ["a", "href", "x?a=1&b=2", "data-id", "y", "title", "z", "disabled", undefined],
    ["/a"]
  ]);
  assert.deepEqual(summary('<img/src="a.png"/onerror=x()/><br/>'), [
    ["img", "src", "a.png", "onerror", "x()/"],
    ["br"]
  ]);
  // Quoted values, comments and text are not tags.
  assert.deepEqual(summary('<p title="<b src=x>"> 1 < 2 <!-- <i> --> src=y </p>'), [
    ["p", "title", "<b src=x>"],
    ["/p"]
  ]);
  // A quote outside a value is part of a name, and <!--> is a complete comment.
  assert.deepEqual(summary('<p "><b>"><!--><i>-->'), [["p", '"', undefined], ["b"], ["i"]]);
  assert.deepEqual(summary('<a href="java&#115cript&colon;x">'), [["a", "href", "javascript:x"]]);
});

test("reports the line of a tag and whether it is closed", () => {
  assert.deepEqual(
    htmlTags('<p>\n<a\nhref="x">\n<b title="\n<i>').map(({ name, line, closed }) => [name, line, closed]),
    [["p", 0, true], ["a", 1, true], ["b", 3, false], ["i", 4, true]]
  );
});

const notAllowed = (name) =>
  `raw HTML <${name}> is not allowed in a page; write a placeholder as inline code or as &lt;${name}&gt;`;

for (const [html, name, message] of [
  ['<script src="files/x.js"></script>', "script", "raw HTML <script> is not allowed in a page; use the {{< gist user id >}} shortcode for gists and link to anything else"],
  ['<iframe src="../other/"></iframe>', "iframe", "raw HTML <iframe> is not allowed in a page; use the {{< youtube ID >}} shortcode for YouTube videos and link to anything else"],
  ['<meta http-equiv="refresh" content="0;url=https://example.com/">', "meta"],
  ['<base href="https://example.com/">', "base"],
  ['<form action="/x"></form>', "form"],
  ['<object data="files/x.svg"></object>', "object"],
  ['<embed src="files/x.svg">', "embed"],
  ["<style>p { color: red }</style>", "style"],
  ['<link rel="stylesheet" href="files/x.css">', "link"],
  ["<svg><path/></svg>", "svg"],
  ["<target>", "target"]
]) {
  test(`refuses a raw <${name}> element`, () => {
    // As a block of its own, inside a paragraph and inside another element.
    for (const [source, line] of [[html, 1], [`Text\nand ${html}`, 2], [`<div>\n<p>\n${html.toUpperCase()}</div>`, 3]]) {
      assert.deepEqual(findRawHtmlProblems(source)[0], { line, message: message ?? notAllowed(name) }, source);
    }
  });
}

test("refuses event handlers and javascript: URLs in raw HTML", () => {
  assert.deepEqual(
    findRawHtmlProblems(
      [
        '<p onclick="x()">Text</p>',
        "",
        'A <img src="images/a.png" OnError=x()> and <a href=" java&#115;cript:x()">link</a>',
        "",
        '<video poster="images/a.png"',
        '  onplay="x()"></video>'
      ].join("\n")
    ),
    [
      { line: 1, message: "raw HTML <p> has the event handler onclick, which the site CSP blocks" },
      { line: 3, message: "raw HTML <img> has the event handler onerror, which the site CSP blocks" },
      { line: 3, message: "raw HTML <a> has a javascript: URL in href, which the site CSP blocks" },
      { line: 5, message: "raw HTML <video> has the event handler onplay, which the site CSP blocks" }
    ]
  );
});

test("does not let odd quoting, comments or shortcodes hide an element", () => {
  const messages = (source) => findRawHtmlProblems(source).map(({ message }) => message.slice(0, 40));
  const script = '<script src="x.js"></script>';

  for (const source of [
    `<p ">${script}">`,
    `<!-->${script}-->`,
    `{{% resources title="\`" %}} ${script} \``
  ]) {
    assert.deepEqual(messages(source), ["raw HTML <script> is not allowed in a pa"], source);
  }
  assert.deepEqual(messages(`<div title="\n\n<p a=">${script}">`), ["raw HTML <div> is not closed with >"]);
  assert.deepEqual(messages(`</div title="\n\n<p a=">${script}">`), ["raw HTML </div> is not closed with >"]);
  assert.deepEqual(messages(`<div title="{{% children %}}x>${script}">`), ["raw HTML <div> has a shortcode in a tag"]);
});

test("accepts code samples, ordinary elements, comments and shortcodes", () => {
  const source = [
    "`<script src=x.js>` and `<p onclick=x()>`",
    "",
    "```html",
    '<iframe src="javascript:alert(1)"></iframe>',
    "```",
    "",
    "    <meta http-equiv=refresh>",
    "",
    "&lt;form&gt; \\<base> <https://example.com/> [x](javascript:x)",
    "",
    '<!-- <script src="x.js"></script> -->',
    "",
    '<p title="<script> onclick=x() javascript:x">one=1 <b>on</b><br/></p>',
    "",
    '<video controls><source src="images/a.mp4"></video>',
    "",
    '<a href="{{< ref "awk" >}}">awk</a> {{< youtube abc >}}'
  ].join("\n");

  assert.deepEqual(findRawHtmlProblems(source), []);
});
