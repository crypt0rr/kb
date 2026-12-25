import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { access, mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { reservedTopLevelNames } from "../src/lib/content-paths.mjs";

const scripts = fileURLToPath(new URL("../scripts/", import.meta.url));

// Runs check:content and then the copy step on a small site with an Astro build.
async function publish(change) {
  const root = await mkdtemp(path.join(os.tmpdir(), "kb-content-publish-"));
  const write = async (relative, body) => {
    await mkdir(path.dirname(path.join(root, relative)), { recursive: true });
    await writeFile(path.join(root, relative), body);
  };
  const run = (script) => {
    const result = spawnSync(process.execPath, [path.join(scripts, script)], {
      cwd: root,
      encoding: "utf8"
    });
    return result.stderr.split("\n").filter(Boolean);
  };

  try {
    await write("scripts/content-policy.json", JSON.stringify({ allowedAssetWarnings: [] }));
    await write("content/_index.md", "---\ntitle: Home\n---\n");
    await write("content/tools/x/index.md", "---\ntitle: X\n---\n![A](images/a.png)\n");
    await write("content/tools/x/images/a.png", "png");
    await write("dist/tools/x/index.html", "page");
    await change?.(write, root);
    const check = run("check-content.mjs");
    const copy = run("copy-content-assets.mjs");
    const copied = await access(path.join(root, "dist/tools/x/images/a.png")).then(
      () => true,
      () => false
    );
    return { check, copy, copied, page: await readFile(path.join(root, "dist/tools/x/index.html"), "utf8") };
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

test("copies the files of a page", async () => {
  assert.deepEqual(await publish(), { check: [], copy: [], copied: true, page: "page" });
});

test("refuses reserved top-level names", async () => {
  const files = [
    "_astro/x.css",
    "_headers",
    "_redirects",
    "_routes.json",
    "_worker.js",
    "asset-manifest.json",
    "functions/api.js",
    "js/kb-app.js",
    "pagefind/pagefind.js",
    "tags/x.png"
  ];
  const errors = files.map((file) => {
    const [name] = file.split("/");
    return `error: content/${name}: the name ${name} is reserved for the build or for Cloudflare Pages; rename it`;
  });
  const { check, copy, copied } = await publish(async (write) => {
    for (const file of files) await write(`content/${file}`, "x");
  });

  assert.deepEqual(check.sort(), errors);
  assert.deepEqual(copy.sort(), errors);
  assert.equal(copied, false);
});

test("refuses a page at a reserved address", async () => {
  const { check, copy } = await publish(async (write) => {
    await write("content/404.md", "---\ntitle: T\n---\n");
    await write("content/tags.md", "---\ntitle: T\n---\n");
  });

  assert.deepEqual(
    check.map((error) => error.slice(0, 47)).sort(),
    ["error: content/404.md: the name 404 is reserved", "error: content/tags.md: the name tags is reserv"]
  );
  assert.deepEqual(copy.sort(), check.sort());
});

test("refuses a file on top of a page", async () => {
  const { check, copy, copied, page } = await publish((write) =>
    write("content/tools/x/index.html", "replaced")
  );

  assert.ok(
    check.includes("error: content/tools/x/index.html: the build writes the page /tools/x/ here; rename it")
  );
  assert.deepEqual(copy, [
    "error: content/tools/x/index.html: dist/tools/x/index.html already exists; the build wrote it, or dist/ is not from a fresh build"
  ]);
  assert.deepEqual([copied, page], [false, "page"]);
});

test("refuses a folder on top of a page", async () => {
  const { check, copy, copied } = await publish(async (write) => {
    await write("content/tools/x/index.md", "---\ntitle: X\n---\n![A](images/a.png) ![B](index.html/b.png)\n");
    await write("content/tools/x/index.html/b.png", "png");
  });

  assert.deepEqual(check, [
    "error: content/tools/x/index.html: the build writes the page /tools/x/ here; rename it"
  ]);
  assert.match(copy.join("\n"), /^error: content\/tools\/x\/index\.html: dist\/tools\/x\/index\.html already exists[^\n]*$/);
  assert.equal(copied, false);
});

test("refuses a file with the address of a page", async () => {
  const { check, copy } = await publish(async (write) => {
    await write("content/tools/note.md", "---\ntitle: Note\n---\n[File](../note)\n");
    await write("content/tools/note", "x");
    await write("dist/tools/note/index.html", "page");
  });

  assert.ok(
    check.includes("error: content/tools/note: the build writes the page /tools/note/ here; rename it")
  );
  assert.match(copy.join("\n"), /^error: content\/tools\/note: dist\/tools\/note already exists/);
});

test("refuses symbolic links to files, folders and nothing", async () => {
  const { check, copy, copied } = await publish(async (write, root) => {
    await write("secret/id.txt", "secret");
    await symlink(path.join(root, "secret/id.txt"), path.join(root, "content/tools/x/id.txt"));
    await symlink(path.join(root, "secret"), path.join(root, "content/tools/x/files"));
    await symlink(path.join(root, "gone.md"), path.join(root, "content/tools/gone.md"));
  });
  const errors = ["gone.md", "x/files", "x/id.txt"].map(
    (name) => `error: content/tools/${name}: symbolic links are not published; commit the file itself`
  );

  assert.deepEqual(check.sort(), errors);
  assert.deepEqual(copy.sort(), errors);
  assert.equal(copied, false);
});

test("reserves every name the build and the static files put in dist/", async () => {
  const names = [...(await readdir("static")), ...(await readdir("public"))];
  for (const page of await readdir("src/pages")) {
    // index.astro and 404.astro become HTML files, search.json.ts drops its extension.
    if (!page.startsWith("[")) names.push(page.replace(/\.astro$/, ".html").replace(/\.ts$/, ""));
  }

  assert.ok(names.includes("404.html") && names.includes("search.json") && names.includes("js"));
  assert.deepEqual(names.filter((name) => !reservedTopLevelNames.has(name)), []);
});
