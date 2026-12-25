import { access, cp, mkdir, readdir } from "node:fs/promises";
import path from "node:path";
import { isPrivateContentPath, publishProblem } from "../src/lib/content-paths.mjs";

const root = process.cwd();
const contentDir = path.join(root, "content");
const distDir = path.join(root, "dist");
const copies = [];
const errors = [];

async function walk(dir) {
  const entries = await readdir(dir, { withFileTypes: true });

  for (const entry of entries) {
    const source = path.join(dir, entry.name);
    const relative = path.relative(contentDir, source);

    // Dot-segment paths (.gitkeep, .DS_Store, caches, secrets) are never published.
    if (isPrivateContentPath(relative)) {
      continue;
    }

    const problem = publishProblem(relative, entry);
    if (problem) {
      errors.push(`content/${relative}: ${problem}`);
      continue;
    }

    if (entry.isDirectory()) {
      await walk(source);
      continue;
    }

    if (entry.name.endsWith(".md")) {
      continue;
    }

    const target = path.join(distDir, relative);
    if (await exists(target)) {
      errors.push(
        `content/${relative}: dist/${relative} already exists; the build wrote it, or dist/ is not from a fresh build`
      );
      continue;
    }
    copies.push([source, target]);
  }
}

await walk(contentDir);

// Nothing is copied when a file is refused, so a failed build is never half done.
if (errors.length) {
  for (const error of errors) console.error(`error: ${error}`);
  process.exit(1);
}

for (const [source, target] of copies) {
  await mkdir(path.dirname(target), { recursive: true });
  await cp(source, target);
}

for (const cloudflareFile of ["_headers", "_redirects"]) {
  const source = path.join(root, "public", cloudflareFile);
  if (await exists(source)) {
    await cp(source, path.join(distDir, cloudflareFile));
  }
}

async function exists(file) {
  try {
    await access(file);
    return true;
  } catch {
    return false;
  }
}
