import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { findLeftoverMarkdown } from "../src/lib/leftover-markdown.mjs";
import { createMarkdown } from "../src/lib/links.mjs";

const script = fileURLToPath(new URL("../scripts/smoke-build.mjs", import.meta.url));
const markdown = createMarkdown();

test("finds each kind of leftover Markdown in a rendered article", () => {
  const cases = [
    ["Run VBoxManage modifyvm <vm> --cpus 4", "unknown HTML element <vm>"],
    ["| admin | <SEE COMMENT> |\n| --- | --- |", "unknown HTML element <see>"],
    ["<section>Files</section>\n[Tool](https://example.com/)", "raw Markdown link (Files [Tool](https://example.com/))"],
    ["Run id` first", "stray backtick (Run id` first)"],
    ["| Works | :x: |\n| --- | --- |", "emoji code (Works :x:)"],
    ["- [x] Done", "task list marker ([x] Done)"],
    ["- [ ] Open", "task list marker ([ ] Open)"],
    ["{{% notice info %}}", "leftover shortcode ({{% notice info %}})"],
    ['{{< ref "awk" >}}', "leftover shortcode ({{&lt; ref &quot;awk&quot; &gt;}})"]
  ];

  for (const [source, expected] of cases) {
    assert.deepEqual(findLeftoverMarkdown(markdown.render(source)), [expected], source);
  }
});

test("accepts code, escaped placeholders, attribute text and colon-separated values", () => {
  const source = [
    "Run `modifyvm <vm>` or [`-h`] with `[x]`, `:x:` and `{{% x %}}`.",
    "",
    "```plain",
    "- [x] [a](b) :x: <target> ` {{< ref >}}",
    "```",
    "",
    '![:x: <vm> "a > b"](x.png)',
    "",
    "&lt;blank&gt; <admin@example.com> ff:ff:ff:ff:ff:ff C:\\x:y: 10:30:00 ::1 {{7*7}} **bold** <br>",
    "<!-- [x] ` -->"
  ].join("\n");

  assert.deepEqual(findLeftoverMarkdown(markdown.render(source)), []);
});

test("the smoke test reports leftover Markdown with its page", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "kb-smoke-"));

  try {
    const pageDir = path.join(root, "dist", "tools", "alpha");
    await mkdir(pageDir, { recursive: true });
    await writeFile(
      path.join(pageDir, "index.html"),
      "<body><nav>`</nav><article class=\"content\">\n<p>Run id` <vm></p>\n</article><p>`</p></body>"
    );
    const result = spawnSync(process.execPath, [script], { cwd: root, encoding: "utf8" });

    assert.equal(result.status, 1);
    assert.deepEqual(
      result.stderr.split("\n").filter((line) => line.startsWith("error: tools/alpha/")),
      [
        "error: tools/alpha/index.html: unknown HTML element <vm>",
        "error: tools/alpha/index.html: stray backtick (Run id`)"
      ]
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
