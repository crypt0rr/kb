import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));

test("the page template in CONTRIBUTING.md passes the content check", async () => {
  const guide = await readFile(path.join(root, "CONTRIBUTING.md"), "utf8");
  const template = guide.match(/^````markdown\n([\s\S]*?)^````$/m)?.[1];
  assert.ok(template, "template not found");

  const site = await mkdtemp(path.join(os.tmpdir(), "kb-template-"));
  try {
    await mkdir(path.join(site, "scripts"), { recursive: true });
    await mkdir(path.join(site, "content/tools/other/toolname"), { recursive: true });
    await writeFile(path.join(site, "scripts/content-policy.json"), '{ "allowedAssetWarnings": [] }');
    await writeFile(path.join(site, "content/_index.md"), "---\ntitle: Home\n---\n");
    await writeFile(path.join(site, "content/tools/other/toolname/index.md"), template);

    const result = spawnSync(process.execPath, [path.join(root, "scripts/check-content.mjs")], {
      cwd: site,
      encoding: "utf8"
    });
    assert.equal(result.stderr, "");
    assert.equal(result.status, 0);
  } finally {
    await rm(site, { recursive: true, force: true });
  }
});

test("git ignores no file that the build publishes", () => {
  const ignored = (file) =>
    spawnSync("git", ["check-ignore", "--quiet", "--no-index", file], { cwd: root }).status === 0;

  for (const file of ["public/_redirects", "public/_headers", "content/x/files/a.msi", "content/x/files/b/a.cab"]) {
    assert.equal(ignored(file), false, file);
  }
  for (const file of ["content/.rumdl_cache/x", "content/x/files/.DS_Store", "dist/index.html"]) {
    assert.equal(ignored(file), true, file);
  }
});
