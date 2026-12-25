// Shared publishing rules for files under content/. Any path segment that
// starts with "." (for example `.env` or `.git-credentials/token`) is private:
// it is never rendered as a page, copied to dist/, or listed in the public
// asset manifest.

// Housekeeping files that are skipped silently instead of being reported.
export const ignoredContentFiles = new Set([".DS_Store", ".gitkeep"]);

// Local tool caches that may exist in a working copy and are skipped silently.
export const ignoredContentDirectories = new Set([".rumdl_cache"]);

// Names that Windows cannot store. A clone or an extracted zip with such a file
// fails there, and a backslash also reads as a folder in URLs.
const windowsReservedName = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\..*)?$/i;

export function isPortableName(name) {
  return !/[<>:"|?*\\\u0000-\u001f]|[. ]$/.test(name) && !windowsReservedName.test(name);
}

// Top-level names in dist/ that content/ must not use. The copy step and
// check:content both refuse them.
export const reservedTopLevelNames = new Set([
  // Cloudflare Pages runs or applies these.
  "_worker.js",
  "_headers",
  "_redirects",
  "_routes.json",
  "functions",
  // Written by Astro, Pagefind and the asset manifest.
  "_astro",
  "pagefind",
  "index.html",
  "404",
  "404.html",
  "tags",
  "search.json",
  "asset-manifest.json",
  "sitemap-index.xml",
  "sitemap-0.xml",
  // Copied from static/.
  "images",
  "js"
]);

/**
 * Why the build refuses to publish a directory entry, or "" when it may. A
 * symbolic link could publish a file from outside content/.
 */
export function publishProblem(relativePath, entry) {
  if (entry.isSymbolicLink()) return "symbolic links are not published; commit the file itself";
  const name = relativePath.replace(/\.md$/, "");
  return reservedTopLevelNames.has(name)
    ? `the name ${name} is reserved for the build or for Cloudflare Pages; rename it`
    : "";
}

export function contentPathSegments(relativePath) {
  return String(relativePath ?? "")
    .split(/[\\/]+/)
    .filter(Boolean);
}

export function isPrivateContentPath(relativePath) {
  return contentPathSegments(relativePath).some((segment) => segment.startsWith("."));
}

// True for private paths that are expected housekeeping (a `.gitkeep` marker,
// a Finder `.DS_Store`, or anything inside an ignored cache directory) rather
// than an accidentally committed secret. Housekeeping names only count for
// files, so a directory named `.gitkeep` is still walked and reported.
export function isIgnoredContentPath(relativePath, { directory = false } = {}) {
  const segments = contentPathSegments(relativePath);
  if (!segments.length) return false;
  if (segments.slice(0, -1).some((segment) => ignoredContentDirectories.has(segment))) {
    return true;
  }
  const name = segments.at(-1);
  return directory ? ignoredContentDirectories.has(name) : ignoredContentFiles.has(name);
}
