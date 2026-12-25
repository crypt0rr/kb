import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(new URL("../scripts/check-audit.mjs", import.meta.url));

// Runs the script with a stand-in for npm that prints the given audit report.
async function checkAudit(report) {
  const directory = await mkdtemp(path.join(os.tmpdir(), "kb-check-audit-"));
  try {
    await writeFile(path.join(directory, "npm"), "#!/bin/sh\nprintf '%s' \"$AUDIT_REPORT\"\n", {
      mode: 0o755
    });
    return spawnSync(process.execPath, [script], {
      encoding: "utf8",
      env: {
        ...process.env,
        PATH: `${directory}${path.delimiter}${process.env.PATH}`,
        AUDIT_REPORT: report
      }
    });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

test("passes when npm audit reports no vulnerabilities", async () => {
  const { status, stdout } = await checkAudit(JSON.stringify({ vulnerabilities: {} }));

  assert.equal(status, 0);
  assert.match(stdout, /no vulnerabilities found/);
});

test("fails on an advisory of any severity", async () => {
  const { status, stderr } = await checkAudit(
    JSON.stringify({
      vulnerabilities: {
        example: { name: "example", severity: "low", via: [{ title: "Example advisory" }] }
      }
    })
  );

  assert.equal(status, 1);
  assert.match(stderr, /- example \(low\)\n  - Example advisory/);
});

test("fails when npm audit gives no usable report", async () => {
  for (const report of ["", "{", JSON.stringify({ error: { summary: "registry down" } })]) {
    assert.equal((await checkAudit(report)).status, 1, report);
  }
});
