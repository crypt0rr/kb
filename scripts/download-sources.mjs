import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { slash } from "../src/lib/links.mjs";

export const sourcesPath = "scripts/download-sources.json";
// Values of `source` for files made for this site and for files without an
// identical public copy.
export const OWN = "own";
export const UNKNOWN = "unknown";

// Files that only hold data. Every other type needs an entry, so a new kind of
// executable, script or archive cannot slip through.
const dataExtensions = new Set([
  ".avif",
  ".config",
  ".csv",
  ".gif",
  ".ico",
  ".jpeg",
  ".jpg",
  ".json",
  ".mov",
  ".mp4",
  ".pdf",
  ".png",
  ".svg",
  ".txt",
  ".webm",
  ".webp",
  ".xlsx",
  ".xml"
]);
const requiredFields = ["sha256", "source", "version", "licence"];
const optionalFields = ["member", "note"];

export function needsSource(relative) {
  return !dataExtensions.has(path.extname(relative).toLowerCase());
}

export async function readDownloadSources(root) {
  let raw;
  try {
    raw = await readFile(path.join(root, sourcesPath), "utf8");
  } catch (error) {
    if (error.code === "ENOENT") return {};
    throw error;
  }
  const parsed = JSON.parse(raw);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("expected an object with one entry per file");
  }
  return parsed;
}

export async function checkDownloadSources(root, files) {
  const errors = [];
  let sources;
  try {
    sources = await readDownloadSources(root);
  } catch (error) {
    return { errors: [`${sourcesPath}: ${error.message}`], total: 0, unknown: [] };
  }

  const downloads = files
    .map((file) => ({ file, relative: slash(path.relative(root, file)) }))
    .filter(({ relative }) => needsSource(relative))
    .sort((a, b) => (a.relative < b.relative ? -1 : 1));
  const present = new Set(downloads.map(({ relative }) => relative));

  for (const { file, relative } of downloads) {
    const entry = Object.hasOwn(sources, relative) ? sources[relative] : null;
    const sha256 = createHash("sha256")
      .update(await readFile(file))
      .digest("hex");

    if (!entry) {
      errors.push(
        `${relative}: not listed in ${sourcesPath}; add its source, version, licence and "sha256": "${sha256}"`
      );
      continue;
    }

    errors.push(...entryProblems(entry).map((problem) => `${sourcesPath}: ${relative}: ${problem}`));
    if (typeof entry.sha256 === "string" && entry.sha256 !== sha256) {
      errors.push(
        `${relative}: content does not match ${sourcesPath}; expected ${entry.sha256}, found ${sha256}`
      );
    }
  }

  for (const relative of Object.keys(sources)) {
    if (!present.has(relative)) {
      errors.push(`${sourcesPath}: ${relative} does not exist or needs no entry; remove it`);
    }
  }

  return {
    errors,
    total: downloads.length,
    unknown: [...present].filter((relative) => sources[relative]?.source === UNKNOWN)
  };
}

function entryProblems(entry) {
  const problems = [];
  const isText = (value) => typeof value === "string" && value.trim() !== "";

  for (const field of requiredFields) {
    if (!isText(entry[field])) problems.push(`${field} must be a non-empty string`);
  }
  for (const [field, value] of Object.entries(entry)) {
    if (requiredFields.includes(field)) continue;
    if (!optionalFields.includes(field)) problems.push(`unknown field ${field}`);
    else if (!isText(value)) problems.push(`${field} must be a non-empty string`);
  }
  if (isText(entry.source) && ![OWN, UNKNOWN].includes(entry.source) && !/^https?:\/\/\S+$/.test(entry.source)) {
    problems.push(`source must be a URL, "${OWN}", or "${UNKNOWN}"`);
  }
  if (entry.source === UNKNOWN && !isText(entry.note)) {
    problems.push(`an "${UNKNOWN}" source needs a note that says what is known about the file`);
  }
  return problems;
}
