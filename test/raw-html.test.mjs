import assert from "node:assert/strict";
import test from "node:test";
import { htmlTags } from "../src/lib/raw-html.mjs";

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
