import { readFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { parseOptions } from "../src/lib/cli-options.mjs";
import { DEFAULT_JSON_OUTPUT } from "./check-external-links.mjs";

export const ISSUE_TITLE = "Broken external links";
export const ISSUE_AUTHOR = "github-actions[bot]";
export const ROW_LIMIT = 200;
export const SOURCE_LIMIT = 5;

/**
 * Keep one GitHub issue in step with the external link report: create it when
 * links are broken, update it while they are, and close it when none are left.
 * Only links classed as `broken` get on the list, because the other classes are
 * often temporary. For the same reason, a listed link stays until it works or
 * is gone from the site. Returns what was done and the issue number.
 */
export async function syncIssue(report, { api, runUrl = null }) {
  if (!Number.isInteger(report?.summary?.broken) || !report.summary.checked) {
    throw new Error("the report contains no checked links");
  }
  const issue = await findIssue(api);
  const listed = listedUrls(issue?.body);
  const broken = report.results.filter(
    (result) =>
      result.class === "broken" || (result.class !== "ok" && listed.has(code(result.url)))
  );

  if (!broken.length) {
    if (!issue) return { action: "none", number: null };
    await api("POST", `/issues/${issue.number}/comments`, {
      body: withRun("All links on this list work again or are gone from the site.", runUrl)
    });
    await api("PATCH", `/issues/${issue.number}`, { state: "closed", state_reason: "completed" });
    return { action: "closed", number: issue.number };
  }

  const body = renderIssue(report, broken, runUrl);
  if (!issue) {
    const created = await api("POST", "/issues", { title: ISSUE_TITLE, body });
    return { action: "created", number: created.number };
  }
  await api("PATCH", `/issues/${issue.number}`, { body });

  // GitHub sends no notification for an edited issue, so new links also get a comment.
  const added = broken.filter((result) => !listed.has(code(result.url)));
  if (added.length) {
    const urls = added.slice(0, ROW_LIMIT).map((result) => `- ${code(result.url)}`);
    await api("POST", `/issues/${issue.number}/comments`, {
      body: withRun(`New on the list:\n\n${urls.join("\n")}\n\n`, runUrl).trim()
    });
  }
  return { action: "updated", number: issue.number };
}

// The first column of the table, as renderIssue wrote it.
function listedUrls(body) {
  return new Set([...String(body ?? "").matchAll(/^\| (`[^`]*`) \|/gm)].map(([, url]) => url));
}

// Anyone can open an issue with this title in a public repository, so only one
// that the workflow wrote itself is updated or closed.
async function findIssue(api) {
  for (let page = 1; ; page += 1) {
    const issues = await api("GET", `/issues?state=open&per_page=100&page=${page}`);
    const match = issues.find(
      (issue) =>
        issue.title === ISSUE_TITLE && issue.user?.login === ISSUE_AUTHOR && !issue.pull_request
    );
    if (match || issues.length < 100) return match ?? null;
  }
}

export function renderIssue(report, broken, runUrl = null) {
  const shown = broken.slice(0, ROW_LIMIT);
  const lines = [
    `The weekly link check lists ${broken.length} broken ${broken.length === 1 ? "link" : "links"} (${report.summary.checked} checked, ${report.generatedAt.slice(0, 10)}).`,
    "",
    "| Link | Result | Used in |",
    "| --- | --- | --- |",
    ...shown.map((result) => {
      const reason = Number.isInteger(result.status)
        ? `HTTP ${result.status}`
        : (result.error ?? "no response");
      const sources = result.sources.slice(0, SOURCE_LIMIT).map(code);
      const more = result.sources.length - sources.length;
      if (more > 0) sources.push(`and ${more} more`);
      return `| ${code(result.url)} | ${code(reason)} | ${sources.join("<br>")} |`;
    })
  ];
  if (shown.length < broken.length) {
    lines.push("", `${broken.length - shown.length} more are in the uploaded report.`);
  }
  lines.push(
    "",
    withRun(
      "This text is replaced by every run. A link leaves the list when it works again or is gone from the site; a site that refuses the check keeps it here. The issue closes by itself when the list is empty.",
      runUrl
    )
  );
  return `${lines.join("\n")}\n`;
}

// Code formatting keeps GitHub from notifying people and from adding a
// reference to every repository that a broken link points to.
function code(value) {
  const text = String(value).replace(/\s+/g, " ").replaceAll("`", "'").replaceAll("|", "\\|");
  return `\`${text}\``;
}

function withRun(text, runUrl) {
  return runUrl ? `${text} [Workflow run](${runUrl})` : text;
}

/** Create a function that calls the GitHub REST API for one repository. */
export function createApi({ token, repository, baseUrl = "https://api.github.com", fetchImpl = fetch }) {
  if (!token) throw new Error("GITHUB_TOKEN is not set");
  if (!/^[\w.-]+\/[\w.-]+$/.test(repository ?? "")) throw new Error("GITHUB_REPOSITORY is not set");

  return async (method, route, body) => {
    const response = await fetchImpl(`${baseUrl}/repos/${repository}${route}`, {
      method,
      headers: {
        accept: "application/vnd.github+json",
        authorization: `Bearer ${token}`,
        "x-github-api-version": "2022-11-28",
        ...(body ? { "content-type": "application/json" } : {})
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(30_000)
    });
    if (!response.ok) {
      throw new Error(`GitHub answered ${response.status} to ${method} ${route.split("?")[0]}`);
    }
    return response.json();
  };
}

export async function run(argv = process.argv.slice(2), { env = process.env, fetchImpl } = {}) {
  const options = parseOptions(argv, {
    json: { key: "json", type: "path", default: path.resolve(DEFAULT_JSON_OUTPUT) }
  });
  const report = JSON.parse(await readFile(options.json, "utf8"));
  const result = await syncIssue(report, {
    api: createApi({
      token: env.GITHUB_TOKEN,
      repository: env.GITHUB_REPOSITORY,
      baseUrl: env.GITHUB_API_URL,
      fetchImpl
    }),
    runUrl: env.GITHUB_RUN_ID
      ? `${env.GITHUB_SERVER_URL}/${env.GITHUB_REPOSITORY}/actions/runs/${env.GITHUB_RUN_ID}`
      : null
  });
  console.log(
    result.action === "none"
      ? "No broken links and no open issue."
      : `Broken link issue #${result.number} ${result.action}.`
  );
  return result;
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  try {
    await run();
  } catch (error) {
    console.error(`error: ${error.message}`);
    process.exitCode = 1;
  }
}
