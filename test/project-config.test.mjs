import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import test from "node:test";
import { parse } from "yaml";

const readRoot = (file) => readFile(new URL(`../${file}`, import.meta.url), "utf8");
const readWorkflow = async (name) => parse(await readRoot(`.github/workflows/${name}.yml`));
const { scripts } = JSON.parse(await readRoot("package.json"));

test("waits three days before npm picks a new release", async () => {
  assert.match(await readRoot(".npmrc"), /^min-release-age=3$/m);
});

test("has no npm hooks, because ignore-scripts would skip them silently", async () => {
  assert.match(await readRoot(".npmrc"), /^ignore-scripts=true$/m);

  const names = [...Object.keys(scripts), "install", "prepare"];
  const hooks = names.flatMap((name) => [`pre${name}`, `post${name}`]);
  const ignored = [...hooks, "install", "prepare"].filter((name) => name in scripts);
  assert.deepEqual(ignored, []);
});

test("audits dependencies weekly and on dependency changes, not in the build", async () => {
  const build = await readWorkflow("build");
  const commands = build.jobs.build.steps.map((step) => step.run ?? "");
  assert.doesNotMatch([...commands, scripts.validate].join("\n"), /audit/);

  const { on, jobs } = await readWorkflow("dependency-freshness");
  assert.ok(on.schedule.length);
  assert.deepEqual(on.pull_request.paths, ["package.json", "package-lock.json", ".npmrc"]);
  // No condition or continue-on-error, so an advisory always fails the job.
  assert.equal(jobs.audit.if, undefined);
  assert.equal(jobs.audit["continue-on-error"], undefined);
  const audit = jobs.audit.steps.find((step) => step.run === "npm run audit:known");
  assert.deepEqual(Object.keys(audit ?? {}), ["name", "run"]);
  assert.equal(jobs.outdated.if, "github.event_name != 'pull_request'");
});

test("runs the required build check on every pull request to main", async () => {
  const { on, jobs } = await readWorkflow("build");
  assert.deepEqual(on.pull_request, { branches: ["main"] });
  assert.ok(jobs.build);
});

test("cancels outdated runs of pull requests only", async () => {
  const files = await readdir(new URL("../.github/workflows/", import.meta.url));
  let checked = 0;
  for (const file of files) {
    const { on, concurrency } = await readWorkflow(file.replace(/\.yml$/, ""));
    if (!on.pull_request) continue;
    // Other events use the unique run ID, so their runs never share a group.
    assert.deepEqual(
      concurrency,
      {
        group: "${{ github.workflow }}-${{ github.event.pull_request.number || github.run_id }}",
        "cancel-in-progress": true
      },
      file
    );
    checked += 1;
  }
  assert.ok(checked >= 4);
});
