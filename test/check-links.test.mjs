import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(new URL("../scripts/check-links.mjs", import.meta.url));

async function checkLinks(files) {
  const root = await mkdtemp(path.join(os.tmpdir(), "kb-check-links-"));

  try {
    const site = {
      "content/_index.md": "---\ntitle: Root\n---\n",
      "content/tools/beta/index.md": [
        "---",
        "title: Beta",
        "---",
        "## Usage",
        "",
        '<div id="Raw_Block"></div>'
      ].join("\n"),
      "content/tools/plan/index.md": "---\ntitle: Plan\ndraft: true\n---\n",
      "content/tools/beta/images/a b&c.png": "png",
      ...files
    };
    for (const [file, body] of Object.entries(site)) {
      await mkdir(path.dirname(path.join(root, file)), { recursive: true });
      await writeFile(path.join(root, file), body);
    }
    const result = spawnSync(process.execPath, [script], { cwd: root, encoding: "utf8" });
    return {
      status: result.status,
      errors: result.stderr.split("\n").filter(Boolean)
    };
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

const frontmatter = ["---", "title: Alpha", "---", ""];
const alpha = (...lines) => ({
  "content/tools/alpha/index.md": [...frontmatter, ...lines].join("\n")
});

test("reports links that fail on the site on their real line", async () => {
  const { status, errors } = await checkLinks({
    ...alpha(
      "[Markdown](../beta/index.md)",
      "[Draft](../plan/index.md)",
      "",
      "- [HTML](../beta.html)",
      "- [Index](/tools/beta/index.html)",
      "",
      "Text with a [good](../beta/#usage) link",
      "and an [anchor](../beta/#Usage) in another case.",
      "",
      "| Link |",
      "| ---- |",
      "| [Raw](../beta/#raw-block) |",
      "",
      "<p>",
      '<a href="../beta/index.md">Raw HTML</a>',
      "</p>",
      "",
      "[Repository](../../../package.json)"
    ),
    "package.json": "{}"
  });
  const hint = "pages have no .md or .html address, so link to the folder or use a ref shortcode";

  assert.equal(status, 1);
  assert.deepEqual(errors, [
    `error: content/tools/alpha/index.md:5: missing link target ../beta/index.md; ${hint}`,
    `error: content/tools/alpha/index.md:6: missing link target ../plan/index.md; ${hint}`,
    `error: content/tools/alpha/index.md:8: missing link target ../beta.html; ${hint}`,
    `error: content/tools/alpha/index.md:9: missing link target /tools/beta/index.html; ${hint}`,
    "error: content/tools/alpha/index.md:12: missing anchor #Usage in /tools/beta/",
    "error: content/tools/alpha/index.md:16: missing anchor #raw-block in /tools/beta/",
    `error: content/tools/alpha/index.md:19: missing link target ../beta/index.md; ${hint}`,
    "error: content/tools/alpha/index.md:22: missing link target ../../../package.json"
  ]);
});

test("accepts page, anchor, ref and encoded file links, and Markdown links in the README", async () => {
  const result = await checkLinks({
    ...alpha(
      "[Page](../beta/) [Usage](../beta/#usage) [Raw](/tools/beta/#Raw_Block)",
      '[Ref]({{< ref "beta#Usage" >}}) [File]({{< ref "../beta/index.md" >}})',
      "![Image](../beta/images/a%20b%26c.png)",
      '<img src="../beta/images/a%20b&amp;c.png" alt="">'
    ),
    "README.md": "[Page](content/tools/beta/index.md) [Folder](content/tools/beta/)\n"
  });

  assert.deepEqual(result, { status: 0, errors: [] });
});

test("resolves links from the address of a page", async () => {
  // A browser opens content/tools/note.md at /tools/note/.
  const { errors } = await checkLinks({
    "content/tools/note.md": [
      ...frontmatter,
      "[Page](../beta/) ![Image](../beta/images/a%20b%26c.png)",
      "[Page](beta/) ![Image](beta/images/a%20b%26c.png)"
    ].join("\n")
  });

  assert.deepEqual(errors, [
    "error: content/tools/note.md:6: missing link target beta/",
    "error: content/tools/note.md:6: missing asset target beta/images/a%20b%26c.png"
  ]);
});

test("counts every line of a paragraph and around a shortcode", async () => {
  const { errors } = await checkLinks(
    alpha(
      "`Code",
      "span` ![Alt",
      "text](../beta/images/a%20b%26c.png) [7](../gone/)",
      '[Title](../beta/ "Two',
      'lines") [9](../gone/) {{% notice info %}}![9](gone.png)',
      '<a href="../gone/">10</a> <a href="{{< ref "beta" >}}">Beta</a>',
      "{{% /notice %}}",
      "    ![Code](gone.png)"
    )
  );

  assert.deepEqual(errors, [
    "error: content/tools/alpha/index.md:7: missing link target ../gone/",
    "error: content/tools/alpha/index.md:9: missing link target ../gone/",
    "error: content/tools/alpha/index.md:9: missing asset target gone.png",
    "error: content/tools/alpha/index.md:10: missing link target ../gone/"
  ]);
});

test("reports missing targets and an id that a ref cannot reach", async () => {
  const { errors } = await checkLinks(
    alpha(
      "[Gone](../gone/) ![Gone](images/gone.png) [Gone](#gone)",
      '{{< ref "gone" >}}',
      "",
      '{{< ref "beta#Raw_Block" >}}',
      "",
      "![Page](../beta/)"
    )
  );

  assert.deepEqual(errors, [
    "error: content/tools/alpha/index.md:5: missing link target ../gone/",
    "error: content/tools/alpha/index.md:5: missing asset target images/gone.png",
    "error: content/tools/alpha/index.md:5: missing anchor #gone in /tools/alpha/",
    "error: content/tools/alpha/index.md:10: missing asset target ../beta/",
    "error: content/tools/alpha/index.md:6: missing link target gone",
    "error: content/tools/alpha/index.md:8: missing anchor #Raw_Block in /tools/beta/"
  ]);
});
