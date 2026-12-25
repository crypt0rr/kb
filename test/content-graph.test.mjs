import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { buildContentGraph, collectMarkdownTargets } from "../src/lib/content-graph.mjs";
import { createGraphReport, renderMarkdown } from "../scripts/content-graph.mjs";
import { describeCorpus } from "./helpers/corpus.mjs";

test("builds deterministic references and reverse edges without treating assets as pages", async () => {
  const contentRoot = await mkdtemp(path.join(os.tmpdir(), "kb-content-graph-"));

  try {
    await mkdir(path.join(contentRoot, "tools", "alpha", "files"), { recursive: true });
    await mkdir(path.join(contentRoot, "tools", "beta"), { recursive: true });
    await mkdir(path.join(contentRoot, "tools", "gamma"), { recursive: true });
    await writeFile(path.join(contentRoot, "_index.md"), "---\ntitle: Root\n---\n");
    await writeFile(
      path.join(contentRoot, "tools", "_index.md"),
      "---\ntitle: Tools\n---\n"
    );
    await writeFile(
      path.join(contentRoot, "tools", "alpha", "index.md"),
      `---\ntitle: Alpha\n---\n[Beta](../beta/#overview)\n{{< ref "gamma" >}}\n![asset](files/sample.txt)\n`
    );
    await writeFile(
      path.join(contentRoot, "tools", "beta", "index.md"),
      "---\ntitle: Beta\n---\n## Overview\n"
    );
    await writeFile(
      path.join(contentRoot, "tools", "gamma", "index.md"),
      "---\ntitle: Gamma\n---\n"
    );
    await writeFile(path.join(contentRoot, "tools", "alpha", "files", "sample.txt"), "asset");

    const targets = collectMarkdownTargets(
      "[Beta](../beta/#overview)\n{{< ref \"gamma\" >}}\n![asset](files/sample.txt)"
    );
    assert.deepEqual(
      targets.map(({ kind, value, shortcode }) => ({ kind, value, shortcode })),
      [
        { kind: "link", value: "../beta/#overview", shortcode: false },
        { kind: "asset", value: "files/sample.txt", shortcode: undefined },
        { kind: "link", value: "gamma", shortcode: true }
      ]
    );

    const graph = buildContentGraph({ contentRoot });
    assert.equal(graph.summary.pages, 5);
    assert.equal(graph.summary.referenceCount, 2);
    assert.equal(graph.summary.uniqueReferenceCount, 2);
    assert.equal(graph.unresolved.length, 0);
    assert.deepEqual(
      graph.edges.map(({ fromUrl, toUrl, fragment }) => ({ fromUrl, toUrl, fragment })),
      [
        { fromUrl: "/tools/alpha/", toUrl: "/tools/beta/", fragment: "overview" },
        { fromUrl: "/tools/alpha/", toUrl: "/tools/gamma/", fragment: "" }
      ]
    );
    assert.equal(graph.incoming.get("/tools/beta/").length, 1);
    assert.deepEqual(graph.isolatedPages, ["/", "/tools/"]);

    const report = createGraphReport(graph, { limit: 1 });
    assert.equal(report.pages.length, 5);
    assert.equal(report.edges.length, 2);
    assert.equal(report.unresolvedReferences.length, 0);
    assert.deepEqual(report.isolatedPreview, ["/"]);
    assert.match(renderMarkdown(report), /Pages without explicit references/);
  } finally {
    await rm(contentRoot, { recursive: true, force: true });
  }
});

test("ignores ref shortcodes shown as code", () => {
  const targets = collectMarkdownTargets(
    'Write `{{< ref "missing" >}}`.\n\n```plain\n{{< ref "gone" >}}\n```\n\n[Alpha]({{< ref "alpha" >}})'
  );

  assert.deepEqual(
    targets.filter((target) => target.shortcode).map(({ value, line }) => ({ value, line })),
    [{ value: "alpha", line: 7 }]
  );
});

test("validates anchors against the ids the renderer emits", async () => {
  const contentRoot = await mkdtemp(path.join(os.tmpdir(), "kb-content-anchors-"));

  try {
    await mkdir(path.join(contentRoot, "tools", "alpha"), { recursive: true });
    await mkdir(path.join(contentRoot, "tools", "beta"), { recursive: true });
    await mkdir(path.join(contentRoot, "tools", "draft"), { recursive: true });
    await writeFile(path.join(contentRoot, "_index.md"), "---\ntitle: Root\n---\n");
    await writeFile(
      path.join(contentRoot, "tools", "beta", "index.md"),
      "---\ntitle: Beta\n---\n## Usage\n\n## Usage\n\n## [Link](https://x.y) title\n"
    );
    await writeFile(
      path.join(contentRoot, "tools", "draft", "index.md"),
      "---\ntitle: Draft\ndraft: true\n---\n"
    );

    const write = (body) =>
      writeFile(path.join(contentRoot, "tools", "alpha", "index.md"), `---\ntitle: Alpha\n---\n${body}\n`);

    await write('[Second](../beta/#usage-1)\n[Link](../beta/#link-title)\n{{< ref "beta#usage-1" >}}');
    let graph = buildContentGraph({ contentRoot });
    assert.equal(graph.summary.missingAnchors, 0);
    assert.equal(graph.summary.brokenLinks, 0);
    assert.equal(graph.summary.referenceCount, 3);

    await write("[Link](../beta/#link-https-x-y-title)");
    graph = buildContentGraph({ contentRoot });
    assert.equal(graph.summary.missingAnchors, 1);

    await write('{{< ref "draft" >}}');
    graph = buildContentGraph({ contentRoot });
    assert.equal(graph.summary.brokenLinks, 1);
    assert.deepEqual(graph.unresolved.map(({ target, line }) => [target, line]), [["draft", 4]]);
  } finally {
    await rm(contentRoot, { recursive: true, force: true });
  }
});

test("represents the full publishable corpus and resolves every page reference", () => {
  const corpus = describeCorpus();
  const graph = buildContentGraph();
  const urls = new Set(graph.pages.map((page) => page.url));

  assert.equal(graph.summary.pages, corpus.published.length);
  assert.deepEqual(graph.pages.map((page) => page.url).sort(), corpus.publishedUrls);
  assert.equal(urls.size, graph.pages.length);
  assert.equal(graph.unresolved.length, 0);
  assert.ok(graph.summary.referenceCount > 0);
  assert.ok(graph.edges.every((edge) => urls.has(edge.fromUrl) && urls.has(edge.toUrl)));
});
