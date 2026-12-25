import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";
import { parseOptions } from "../src/lib/cli-options.mjs";
import { parseArguments as externalLinks } from "../scripts/check-external-links.mjs";
import { parseArguments as outdated } from "../scripts/check-outdated.mjs";
import { parseArguments as graph } from "../scripts/content-graph.mjs";
import { parseArguments as health } from "../scripts/content-health.mjs";
import { parseArguments as review } from "../scripts/content-review.mjs";
import { parseArguments as markReviewed } from "../scripts/mark-reviewed.mjs";

const reports = { externalLinks, graph, health, review };
const all = { ...reports, outdated, markReviewed };

test("every script rejects unknown options and missing values", () => {
  for (const [name, parse] of Object.entries(all)) {
    const option = name === "markReviewed" ? "--date" : "--summary-file";
    assert.throws(() => parse(["--nope"]), /^Error: Unknown option --nope$/, name);
    assert.throws(() => parse(["--nope=1"]), /^Error: Unknown option --nope$/, name);
    assert.throws(() => parse(["-x"]), /^Error: Unknown option -x$/, name);
    assert.throws(() => parse([option]), new RegExp(`^Error: ${option} requires a value$`), name);
    assert.throws(() => parse([`${option}=`]), new RegExp(`^Error: ${option} requires a value$`), name);
    assert.throws(() => parse([option, "--nope"]), new RegExp(`^Error: ${option} requires a value$`), name);
  }
});

test("every script keeps everything after the first equals sign", () => {
  assert.equal(markReviewed(["--date=2026-10-01=junk"]).date, "2026-10-01=junk");
  for (const [name, parse] of Object.entries({ ...reports, outdated })) {
    for (const argv of [["--summary-file=/tmp/a=b.md"], ["--summary-file", "/tmp/a=b.md"]]) {
      assert.equal(parse(argv).summaryFile, "/tmp/a=b.md", name);
    }
    assert.throws(() => parse(["extra"]), /^Error: Unexpected argument extra$/, name);
  }
});

test("report scripts share their output options and check numbers", () => {
  for (const [name, parse] of Object.entries(reports)) {
    const defaults = parse([]);
    assert.match(defaults.output, /\.reports\/[\w-]+\.md$/, name);
    assert.match(defaults.json, /\.reports\/[\w-]+\.json$/, name);
    assert.equal(defaults.summaryFile, undefined, name);
    assert.equal(path.resolve(parse(["--output", "a.md"]).output), path.resolve("a.md"), name);
  }
  for (const [name, parse] of Object.entries({ graph, health, review })) {
    assert.equal(parse(["--limit=5"]).limit, 5, name);
    for (const value of ["0", "-1", "1.5", "many"]) {
      assert.throws(() => parse(["--limit", value]), /^Error: --limit must be a positive integer$/, name);
    }
  }
});

test("treats arguments after a double dash as positional", () => {
  const spec = { all: { key: "all", type: "flag", default: false } };
  assert.deepEqual(parseOptions(["--all", "a", "--", "--b"], spec, { positionals: true }), {
    all: true,
    paths: ["a", "--b"]
  });
  assert.throws(() => parseOptions(["--all=yes"], spec), /^Error: --all does not take a value$/);
});
