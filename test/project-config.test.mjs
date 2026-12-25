import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const readRoot = (file) => readFile(new URL(`../${file}`, import.meta.url), "utf8");
const { scripts } = JSON.parse(await readRoot("package.json"));

test("has no npm hooks, because ignore-scripts would skip them silently", async () => {
  assert.match(await readRoot(".npmrc"), /^ignore-scripts=true$/m);

  const names = [...Object.keys(scripts), "install", "prepare"];
  const hooks = names.flatMap((name) => [`pre${name}`, `post${name}`]);
  const ignored = [...hooks, "install", "prepare"].filter((name) => name in scripts);
  assert.deepEqual(ignored, []);
});
