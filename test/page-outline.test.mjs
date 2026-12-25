import assert from "node:assert/strict";
import test from "node:test";
import { getPages, renderPage } from "../src/lib/content.ts";
import {
  CONTENTS_MIN_HEADINGS,
  collectHeadings,
  contentsList,
  dropRepeatedDescription
} from "../src/lib/page-outline.mjs";

const headings = (html) => collectHeadings(html).map(({ id, text, depth }) => [id, text, depth]);
const render = (...lines) => renderPage({ body: lines.join("\n") });

test("lists the headings of a page with their text and depth", () => {
  const html = render(
    "## Usage",
    "",
    "### Flags of `nmap <target>`",
    "",
    "##### R&D *notes*",
    "",
    "## Usage"
  );

  assert.deepEqual(headings(html), [
    ["usage", "Usage", 0],
    ["flags-of-nmap-target", "Flags of nmap &lt;target&gt;", 1],
    ["r-d-notes", "R&amp;D notes", 2],
    ["usage-1", "Usage", 0]
  ]);
});

test("leaves the permalink sign out and uses the text of an image", () => {
  assert.deepEqual(headings(render("## [Link](https://example.com) title")), [["link-title", "Link title", 0]]);
  assert.deepEqual(headings(render("## Logo ![of the tool](images/logo.png)")).map(([, text]) => text), [
    "Logo of the tool"
  ]);
});

test("skips headings without an id and code that looks like a heading", () => {
  assert.deepEqual(headings('<h2>Files</h2><h2 id="x"></h2>'), []);
  assert.deepEqual(headings(render("```html", '<h2 id="fake">Fake</h2>', "```")), []);
});

test("only long pages get a contents list", () => {
  const body = (count) => render(...Array.from({ length: count }, (_, index) => `## Part ${index}\n`));

  assert.deepEqual(contentsList(body(CONTENTS_MIN_HEADINGS - 1)), []);
  assert.equal(contentsList(body(CONTENTS_MIN_HEADINGS)).length, CONTENTS_MIN_HEADINGS);
});

test("drops a first paragraph that repeats the description", () => {
  const html = render("---", "", "Dump `NTDS.dit` & more.", "", "## Usage");

  assert.doesNotMatch(dropRepeatedDescription(html, "Dump NTDS.dit & more"), /<p>/);
  assert.match(dropRepeatedDescription(html, "Dump NTDS.dit & more"), /^<hr>\s*<h2 id="usage"/);
});

test("keeps a first paragraph that adds something to the description", () => {
  for (const [first, description] of [
    ["Dump hashes from a domain controller.", "Dump hashes"],
    ["Dump hashes", "Dump hashes from a domain controller."],
    ["[Dump hashes](https://example.com)", "Dump hashes"],
    ["Dump hashes ![Example output](images/example.png)", "Dump hashes"],
    ["Dump hashes", ""],
    ["...", ""]
  ]) {
    const html = render(first, "", "Dump hashes");
    assert.equal(dropRepeatedDescription(html, description), html, first);
  }

  const later = render("## Usage", "", "Dump hashes");
  assert.equal(dropRepeatedDescription(later, "Dump hashes"), later);
});

test("dropping the paragraph leaves the headings of every page alone", () => {
  for (const page of getPages()) {
    const html = renderPage(page);
    assert.deepEqual(collectHeadings(dropRepeatedDescription(html, page.description)), collectHeadings(html), page.url);
  }
});
