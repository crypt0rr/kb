import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { isPortableName } from "../src/lib/content-paths.mjs";
import { needsSource } from "../scripts/download-sources.mjs";

const scripts = fileURLToPath(new URL("../scripts/", import.meta.url));
const tool = "content/tools/x/files/tool.exe";
const hash = (value) => createHash("sha256").update(value).digest("hex");
const entry = (overrides) => ({
  sha256: hash("tool"),
  source: "https://example.com/tool.exe",
  version: "1.0",
  licence: "MIT",
  ...overrides
});

async function withSite({ files = { [tool]: "tool" }, sources = {}, policy = [] }, callback) {
  const root = await mkdtemp(path.join(os.tmpdir(), "kb-download-sources-"));
  const write = async (relative, body) => {
    await mkdir(path.dirname(path.join(root, relative)), { recursive: true });
    await writeFile(path.join(root, relative), body);
  };

  try {
    await write("scripts/content-policy.json", JSON.stringify({ allowedAssetWarnings: policy }));
    await write("scripts/download-sources.json", JSON.stringify(sources));
    await write("content/_index.md", "---\ntitle: Home\n---\n\nHome\n");
    await write("content/tools/x/index.md", "---\ntitle: X\n---\n\n{{%resources pattern=\".*\"/%}}\n");
    for (const [file, body] of Object.entries(files)) await write(file, body);
    await callback((script) => {
      const result = spawnSync(process.execPath, [path.join(scripts, script)], {
        cwd: root,
        encoding: "utf8"
      });
      return {
        code: result.status,
        stdout: result.stdout,
        errors: result.stderr.split("\n").filter((line) => line.startsWith("error: "))
      };
    }, root);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

test("accepts a listed download and counts unknown sources", async () => {
  await withSite({ sources: { [tool]: entry({ source: "unknown", note: "Private build" }) } }, async (run) => {
    const result = run("check-content.mjs");
    assert.deepEqual(result.errors, []);
    assert.equal(result.code, 0);
    assert.match(result.stdout, /^1 download\(s\) checked .*, 1 with an unknown source$/m);
  });
});

test("fails on an unlisted download and prints its hash", async () => {
  await withSite({}, async (run) => {
    const result = run("check-content.mjs");
    assert.equal(result.code, 1);
    assert.deepEqual(result.errors, [
      `error: ${tool}: not listed in scripts/download-sources.json; add its source, version, licence and "sha256": "${hash("tool")}"`
    ]);
  });
});

test("fails on a changed download", async () => {
  await withSite({ files: { [tool]: "t00l" }, sources: { [tool]: entry() } }, async (run) => {
    const result = run("check-content.mjs");
    assert.equal(result.code, 1);
    assert.deepEqual(result.errors, [
      `error: ${tool}: content does not match scripts/download-sources.json; expected ${hash("tool")}, found ${hash("t00l")}`
    ]);
  });
});

test("fails on an incomplete entry and on an entry without a file", async () => {
  const gone = "content/tools/x/files/gone.zip";
  await withSite(
    { sources: { [tool]: entry({ licence: "" }), [gone]: entry() } },
    async (run) => {
      assert.deepEqual(run("check-content.mjs").errors, [
        `error: scripts/download-sources.json: ${tool}: licence must be a non-empty string`,
        `error: scripts/download-sources.json: ${gone} does not exist or needs no entry; remove it`
      ]);
    }
  );
});

test("fails on an unusable source, a missing note, and an unknown field", async () => {
  const cases = [
    [{ source: "from a friend" }, 'source must be a URL, "own", or "unknown"'],
    [{ source: "unknown" }, 'an "unknown" source needs a note that says what is known about the file'],
    [{ license: "MIT" }, "unknown field license"],
    [{ member: "" }, "member must be a non-empty string"]
  ];
  for (const [overrides, problem] of cases) {
    await withSite({ sources: { [tool]: entry(overrides) } }, async (run) => {
      assert.deepEqual(run("check-content.mjs").errors, [
        `error: scripts/download-sources.json: ${tool}: ${problem}`
      ]);
    });
  }
  await withSite({ sources: { [tool]: entry({ source: "own", note: "Script" }) } }, async (run) => {
    assert.deepEqual(run("check-content.mjs").errors, []);
  });
});

test("requires a source for every type that is not plain data", () => {
  for (const name of ["a.exe", "a.PS1", "a.xls", "a.zip", "a.tar.gz", "a.nse", "a.c", "PwnKit", "tool-0.12.4"]) {
    assert.equal(needsSource(`content/x/files/${name}`), true, name);
  }
  for (const name of ["a.txt", "a.CSV", "a.png", "a.mp4", "a.pdf"]) {
    assert.equal(needsSource(`content/x/files/${name}`), false, name);
  }
});

test("requires a reason for every allowed unlinked file", async () => {
  const files = { "content/tools/y/files/list.txt": "list" };
  const page = { "content/tools/y/index.md": "---\ntitle: Y\n---\n\nText\n" };
  const allowed = { path: "content/tools/y/files/list.txt", reason: "Used by the page text" };

  await withSite({ files: { ...files, ...page }, policy: [allowed] }, async (run) => {
    assert.deepEqual(run("check-content.mjs").errors, []);
  });
  await withSite({ files: { ...files, ...page }, policy: [{ path: allowed.path }] }, async (run) => {
    assert.match(run("check-content.mjs").errors[0], /entries need a non-empty path and reason/);
  });
});

test("rejects published HTML and file names that Windows cannot store", async () => {
  await withSite(
    {
      files: { "content/tools/x/files/report.html": "<p>", "content/tools/x/files/out\\a.exe": "a" },
      sources: { "content/tools/x/files/report.html": entry({ sha256: hash("<p>") }) }
    },
    async (run) => {
      const { errors } = run("check-content.mjs");
      assert.equal(errors.length, 3);
      assert.match(errors[0], /Windows cannot store the name "out\\\\a\.exe"/);
      assert.match(errors[1], /report\.html: the site's Content-Security-Policy blocks/);
      assert.match(errors[2], /a\.exe: not listed in scripts\/download-sources\.json/);
    }
  );

  for (const name of ["a\\b", "a:b", "a?", "a.", "a ", "NUL", "con.txt", "COM1.log", "a\tb"]) {
    assert.equal(isPortableName(name), false, name);
  }
  for (const name of [".gitkeep", "Hands [off_on] MS cloud.pdf", "console.txt", "com10.txt"]) {
    assert.equal(isPortableName(name), true, name);
  }
});

test("publishes the source in the asset manifest and smoke finds missing files", async () => {
  await withSite({ sources: { [tool]: entry() } }, async (run, root) => {
    assert.equal(run("copy-content-assets.mjs").code, 0);
    assert.equal(run("generate-asset-manifest.mjs").code, 0);
    const manifest = JSON.parse(await readFile(path.join(root, "dist/asset-manifest.json"), "utf8"));
    assert.deepEqual(manifest.assets, [
      { path: "tools/x/files/tool.exe", bytes: 4, ...entry() }
    ]);

    const about = (errors) => errors.filter((error) => error.includes("tool.exe"));
    assert.deepEqual(about(run("smoke-build.mjs").errors), []);
    await rm(path.join(root, "dist/tools/x/files/tool.exe"));
    assert.deepEqual(about(run("smoke-build.mjs").errors), [
      "error: asset-manifest.json: tools/x/files/tool.exe does not exist in dist/"
    ]);
  });
});
