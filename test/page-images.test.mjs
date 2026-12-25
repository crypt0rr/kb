import assert from "node:assert/strict";
import test from "node:test";
import { pageImages } from "../src/lib/page-images.mjs";

const images = (html) => pageImages(html, "tools/other/x/index.html");

test("finds every image a page loads once", () => {
  assert.deepEqual(
    images(`
      <img src="images/a.png" alt="a > b">
      <img alt="" src="./images/a.png">
      <img src="/images/favicon.png" alt="">
      <img src="../y/images/b%20c.webp?v=1#top" alt="">
      <video poster="images/still.jpg" src="videos/demo.mp4"></video>
    `),
    [
      "tools/other/x/images/a.png",
      "images/favicon.png",
      "tools/other/y/images/b c.webp",
      "tools/other/x/images/still.jpg"
    ]
  );
});

test("leaves out linked images, other sites and embedded data", () => {
  assert.deepEqual(
    images(`
      <a href="images/map.svg">map</a>
      <img src="https://example.com/a.png" alt="">
      <img src="//example.com/a.png" alt="">
      <img src="data:image/png;base64,AAAA" alt="">
      <img data-src="images/later.png" alt="">
      &lt;img src="images/code.png"&gt;
    `),
    []
  );
});
