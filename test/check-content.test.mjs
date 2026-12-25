import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, rm, truncate, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(new URL("../scripts/check-content.mjs", import.meta.url));

async function writePage(root, relative, frontmatter, body = "") {
  const file = path.join(root, "content", relative);
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, `---\n${frontmatter}\n---\n${body}\n`);
}

test("reports unresolved, draft-only and ambiguous refs but lets drafts ref drafts", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "kb-check-content-"));

  try {
    await mkdir(path.join(root, "scripts"), { recursive: true });
    await writeFile(
      path.join(root, "scripts", "content-policy.json"),
      JSON.stringify({ allowedAssetWarnings: [] })
    );
    await writePage(root, "_index.md", "title: Root");
    await writePage(root, "commands/dup/index.md", "title: Dup command");
    await writePage(root, "other/dup/index.md", "title: Dup other");
    await writePage(root, "tools/beta/index.md", "title: Beta");
    await writePage(root, "tools/secret/index.md", "title: Secret\ndraft: true");
    await writePage(
      root,
      "tools/plan/index.md",
      "title: Plan\ndraft: true",
      '[Secret]({{< ref "secret" >}})'
    );
    await writePage(
      root,
      "tools/alpha/index.md",
      "title: Alpha",
      [
        '[Beta]({{< ref "beta" >}})',
        '[Exact]({{< ref "commands/dup" >}})',
        '[Dup]({{< ref "dup" >}})',
        '[Secret]({{< ref "secret" >}})',
        '[Missing]({{< ref "missing" >}})'
      ].join("\n")
    );

    const result = spawnSync(process.execPath, [script], { cwd: root, encoding: "utf8" });
    const errors = result.stderr
      .split("\n")
      .filter((line) => line.startsWith("error: "))
      .sort();

    assert.equal(result.status, 1);
    assert.deepEqual(errors, [
      "error: tools/alpha/index.md:6: ambiguous ref dup matches /commands/dup/, /other/dup/; use a path",
      "error: tools/alpha/index.md:7: unresolved ref secret",
      "error: tools/alpha/index.md:8: unresolved ref missing"
    ]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

async function writeAsset(root, relative, body = "asset") {
  const file = path.join(root, "content", relative);
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, body);
}

async function checkPages(writePages) {
  const root = await mkdtemp(path.join(os.tmpdir(), "kb-check-content-"));

  try {
    await mkdir(path.join(root, "scripts"), { recursive: true });
    await writeFile(
      path.join(root, "scripts", "content-policy.json"),
      JSON.stringify({ allowedAssetWarnings: [] })
    );
    await writePage(root, "_index.md", "title: Root");
    await writePages(root);
    const result = spawnSync(process.execPath, [script], { cwd: root, encoding: "utf8" });
    return {
      status: result.status,
      errors: result.stderr.split("\n").filter((line) => line.startsWith("error: "))
    };
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

test("reports shortcodes the renderer cannot parse with file and line", async () => {
  const { status, errors } = await checkPages((root) =>
    writePage(
      root,
      "tools/alpha/index.md",
      "title: Alpha",
      [
        "Intro",
        '{{% notice warning "Careful" %}}',
        "Text",
        "{{% /notice %}}",
        "{{% children depth=1 %}}",
        "{{< youtube QWZ_LjzT39k %}}",
        "{{< figure src=x.png >}}",
        "{{% notice info %}}",
        "Text",
        "{{% /notice %}}}",
        "{{% notice info",
        "{{% children depth=2 %}}"
      ].join("\n")
    )
  );

  assert.equal(status, 1);
  assert.deepEqual(errors, [
    'error: tools/alpha/index.md:5: cannot parse shortcode {{% notice warning "Careful" %}}; use the form {{% notice info %}}',
    'error: tools/alpha/index.md:8: cannot parse shortcode {{% children depth=1 %}}; use the form {{% children depth="1" %}}',
    "error: tools/alpha/index.md:9: cannot parse shortcode {{< youtube QWZ_LjzT39k %}}; use the form {{< youtube ID >}}",
    "error: tools/alpha/index.md:10: unsupported shortcode {{< figure src=x.png >}}",
    "error: tools/alpha/index.md:13: shortcode /notice has an extra closing brace",
    "error: tools/alpha/index.md:14: cannot parse shortcode {{% notice info; use the form {{% notice info %}}",
    'error: tools/alpha/index.md:15: cannot parse shortcode {{% children depth=2 %}}; use the form {{% children depth="1" %}}',
    "error: tools/alpha/index.md: unbalanced notice shortcode"
  ]);
});

test("ignores shortcode-like text in code and accepts braces in a pattern", async () => {
  const result = await checkPages(async (root) => {
    await writePage(
      root,
      "tools/alpha/index.md",
      "title: Alpha",
      [
        "```plain",
        '{{% notice info "x" %}} {{<svg/onload=alert(1)>',
        "```",
        "",
        'Write `{{< ref "missing" >}}` or `{{% figure %}}}`.',
        "",
        "```plain",
        "{{7*7>}}",
        "```",
        "",
        '{{% resources pattern="list-[0-9]{2}.csv" /%}}'
      ].join("\n")
    );
    await mkdir(path.join(root, "content", "tools", "alpha", "files"));
    await writeFile(path.join(root, "content", "tools", "alpha", "files", "list-10.csv"), "a");
  });

  assert.deepEqual(result, { status: 0, errors: [] });
});

test("reports each resources shortcode on a published page that matches no file", async () => {
  const { errors } = await checkPages(async (root) => {
    const body = [
      '{{% resources pattern=".*(exe)" %}}',
      '{{% resources pattern=".*(csv)" %}}',
      '{{% attachments directory="ARM64" %}}',
      '{{% resources pattern="keep" %}}'
    ].join("\n");
    await writePage(root, "tools/alpha/index.md", "title: Alpha", body);
    await writePage(root, "tools/plan/index.md", "title: Plan\ndraft: true", body);
    const files = path.join(root, "content", "tools", "alpha", "files");
    await mkdir(files);
    await writeFile(path.join(files, "list.csv"), "a");
    await writeFile(path.join(files, ".gitkeep"), "");
  });

  assert.deepEqual(errors, [
    "error: tools/alpha/index.md:4: resources shortcode matches no file in files/",
    "error: tools/alpha/index.md:6: attachments shortcode matches no file in files/ARM64/",
    "error: tools/alpha/index.md:7: resources shortcode matches no file in files/"
  ]);
});

test("reports images that are too large for a page", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "kb-check-content-"));

  try {
    await writePage(root, "tools/alpha/index.md", "title: Alpha", "![Map](images/map.svg)");
    for (const [name, bytes] of [
      ["images/large.png", 1024 * 1024 + 1],
      ["images/small.webp", 1024 * 1024],
      ["images/map.svg", 2 * 1024 * 1024]
    ]) {
      const file = path.join(root, "content/tools/alpha", name);
      await mkdir(path.dirname(file), { recursive: true });
      await writeFile(file, Buffer.alloc(bytes));
    }

    const result = spawnSync(process.execPath, [script], { cwd: root, encoding: "utf8" });
    const errors = result.stderr.split("\n").filter((line) => line.includes("too large for an image"));

    assert.deepEqual(errors, [
      "error: content/tools/alpha/images/large.png: 1.0 MB is too large for an image on a page (at most 1.0 MB); save it smaller or as WebP"
    ]);
    assert.equal(result.status, 1);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("reports every file that no page shows, links or lists", async () => {
  const { errors } = await checkPages(async (root) => {
    await writePage(
      root,
      "tools/alpha/index.md",
      "title: Alpha",
      [
        "![Used](images/used.png)",
        "![Encoded](images/a%20b%26c.png)",
        "",
        '<video poster="images/poster.png"><source src="images/demo.mp4"></video>',
        "",
        '<!-- <img src="images/comment.png"> -->',
        "",
        "`![Code](images/code.png)`",
        "",
        "[List](files/linked.txt)",
        '{{% resources pattern=".*(csv)" %}}'
      ].join("\n")
    );
    await writePage(root, "tools/beta/index.md", "title: Beta", "![Other](/tools/alpha/images/other.png)");
    await writePage(root, "tools/plan/index.md", "title: Plan\ndraft: true", "![Draft](images/draft.png)");
    // The page is /tools/note/, so the browser does not look in tools/images/.
    await writePage(root, "tools/note.md", "title: Note", "![Note](images/note.png) ![Alpha](../alpha/images/alpha.png)");
    for (const file of [
      "alpha/images/used.png",
      "alpha/images/a b&c.png",
      "alpha/images/poster.png",
      "alpha/images/demo.mp4",
      "alpha/images/comment.png",
      "alpha/images/code.png",
      "alpha/images/other.png",
      "alpha/files/linked.txt",
      "alpha/files/list.csv",
      "alpha/files/list.txt",
      "plan/images/draft.png",
      "images/note.png",
      "alpha/images/alpha.png"
    ]) {
      await writeAsset(root, `tools/${file}`);
    }
  });
  const advice =
    "no page uses this file; show it, link it or list it with a resources/attachments shortcode, delete it, or add an allowedAssetWarnings entry";

  assert.deepEqual(errors.sort(), [
    `error: content/tools/alpha/files/list.txt: ${advice}`,
    `error: content/tools/alpha/images/code.png: ${advice}`,
    `error: content/tools/alpha/images/comment.png: ${advice}`,
    `error: content/tools/images/note.png: ${advice}`
  ]);
});

test("reports draft and hidden values that are not booleans, and miscapitalised fields", async () => {
  const { status, errors } = await checkPages(async (root) => {
    await writePage(
      root,
      "tools/alpha/index.md",
      'title: Alpha\ndraft: yes\nhidden: "true"\nDescription: Lost\nlinkTitle: A\nAuthor: me'
    );
    await writePage(root, "tools/beta/index.md", "title: Beta\ndraft: false\nhidden: true");
  });

  assert.equal(status, 1);
  assert.deepEqual(errors, [
    "error: tools/alpha/index.md: Description must be written as description",
    "error: tools/alpha/index.md: draft must be true or false, without quotes",
    "error: tools/alpha/index.md: hidden must be true or false, without quotes"
  ]);
});

test("reports the same field mistakes in a cascade once, not for every page below it", async () => {
  const { errors } = await checkPages(async (root) => {
    await writePage(root, "tools/_index.md", "title: Tools\ncascade:\n  Tags: [Tools]\n  draft: yes");
    await writePage(root, "cve/_index.md", 'title: CVE\ncascade: "hidden = no"');
    await writePage(root, "tools/alpha/index.md", "title: Alpha");
    await writePage(root, "tools/beta/index.md", "title: Beta");
  });

  assert.deepEqual(errors.sort(), [
    "error: cve/_index.md: cascade.hidden must be true or false, without quotes",
    "error: tools/_index.md: cascade.Tags must be written as tags",
    "error: tools/_index.md: cascade.draft must be true or false, without quotes"
  ]);
});

test("reports raw HTML that a page may not contain once, with file and line", async () => {
  const { errors } = await checkPages((root) =>
    writePage(
      root,
      "tools/alpha/index.md",
      "title: Alpha",
      ["Text", "", '<script src="https://example.com/x.js"></script>', "", "```html", "<form>", "```"].join("\n")
    )
  );

  assert.deepEqual(errors, [
    "error: tools/alpha/index.md:6: raw HTML <script> is not allowed in a page; use the {{< gist user id >}} shortcode for gists and link to anything else"
  ]);
});

test("reports a file over the size limit", async () => {
  const { errors } = await checkPages(async (root) => {
    await writePage(root, "tools/alpha/index.md", "title: Alpha", "[Demo](files/demo.mp4)");
    await writeAsset(root, "tools/alpha/files/demo.mp4");
    // Only the size matters, so the file takes no disk space.
    await truncate(path.join(root, "content", "tools", "alpha", "files", "demo.mp4"), 25 * 1024 * 1024 + 1);
  });

  assert.deepEqual(errors, ["error: content assets over 25 MB:"]);
});
