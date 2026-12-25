import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createExternalLinkReport } from "../scripts/check-external-links.mjs";
import {
  createApi,
  ISSUE_AUTHOR,
  ISSUE_TITLE,
  ROW_LIMIT,
  run,
  syncIssue
} from "../scripts/report-broken-links.mjs";

const broken = { url: "https://gone.example/a", status: 404, sources: ["content/tools/x/index.md"] };
const report = (...results) =>
  createExternalLinkReport(
    [{ url: "https://ok.example/", status: 200, sources: ["README.md"] }, ...results],
    { generatedAt: "2026-12-25T00:00:00.000Z" }
  );

// A minimal GitHub issue list for one repository.
function fakeGitHub(issues = []) {
  const calls = [];
  const api = async (method, route, body) => {
    calls.push(`${method} ${route.split("?")[0]}`);
    if (method === "GET") {
      const page = Number(new URLSearchParams(route.split("?")[1]).get("page"));
      return issues.filter((issue) => issue.state === "open").slice((page - 1) * 100, page * 100);
    }
    const number = Number(route.match(/^\/issues\/(\d+)/)?.[1]);
    const issue = issues.find((item) => item.number === number);
    if (route.endsWith("/comments")) return (issue.comments ??= []).push(body.body), {};
    if (method === "POST") {
      const created = { number: 900 + issues.length, state: "open", user: { login: ISSUE_AUTHOR }, ...body };
      issues.push(created);
      return created;
    }
    return Object.assign(issue, body);
  };
  return { api, calls, issues };
}

test("creates one issue, updates it, and closes it when the links work", async () => {
  const github = fakeGitHub();
  const runUrl = "https://github.com/o/r/actions/runs/1";

  assert.deepEqual(await syncIssue(report(), github), { action: "none", number: null });
  assert.equal(github.issues.length, 0);

  assert.deepEqual(await syncIssue(report(broken), { ...github, runUrl }), { action: "created", number: 900 });
  assert.equal(github.issues[0].title, ISSUE_TITLE);
  assert.match(github.issues[0].body, /lists 1 broken link \(2 checked, 2026-12-25\)/);
  assert.ok(
    github.issues[0].body.includes("| `https://gone.example/a` | `HTTP 404` | `content/tools/x/index.md` |")
  );
  assert.ok(github.issues[0].body.includes(`[Workflow run](${runUrl})`));

  const second = { url: "https://other.example/", code: "ENOTFOUND", error: "DNS lookup failed", sources: [] };
  assert.deepEqual(await syncIssue(report(broken, second), github), { action: "updated", number: 900 });
  assert.match(github.issues[0].body, /lists 2 broken links/);
  assert.equal(github.issues.length, 1);
  assert.deepEqual(github.issues[0].comments, ["New on the list:\n\n- `https://other.example/`"]);

  await syncIssue(report(broken, second), github);
  assert.equal(github.issues[0].comments.length, 1, "no comment without new links");

  assert.deepEqual(await syncIssue(report(), github), { action: "closed", number: 900 });
  assert.equal(github.issues[0].state, "closed");
  assert.equal(github.issues[0].comments.length, 2);

  assert.deepEqual(await syncIssue(report(broken), github), { action: "created", number: 901 });
});

test("ignores blocked and unreachable links", async () => {
  const github = fakeGitHub();
  const result = await syncIssue(
    report({ url: "https://a.example/", status: 403 }, { url: "https://b.example/", status: 500 }),
    github
  );
  assert.equal(result.action, "none");
});

test("keeps a listed link that could not be checked", async () => {
  const github = fakeGitHub();
  const odd = { ...broken, url: "https://gone.example/a|b" };
  await syncIssue(report(broken, odd), github);

  // The host of the first link now refuses the check, and the second one works.
  const refused = report({ ...broken, status: 429 }, { ...odd, status: 200 });
  assert.deepEqual(await syncIssue(refused, github), { action: "updated", number: 900 });
  assert.match(github.issues[0].body, /lists 1 broken link /);
  assert.ok(github.issues[0].body.includes("| `https://gone.example/a` | `HTTP 429` |"));
  assert.equal(github.issues[0].comments, undefined);

  const unreachable = { ...odd, status: null, code: "TIMEOUT", error: "timed out" };
  await syncIssue(report(broken, unreachable), github);
  assert.match(github.issues[0].body, /lists 1 broken link /, "only a listed link stays without being broken");

  await syncIssue(report(broken, odd), github);
  await syncIssue(report(unreachable), github);
  assert.ok(github.issues[0].body.includes("| `https://gone.example/a\\|b` | `timed out` |"));
});

test("leaves issues and pull requests of others with the same title alone", async () => {
  const others = Array.from({ length: 100 }, (_, index) => ({
    number: index + 1,
    state: "open",
    title: ISSUE_TITLE,
    user: { login: index ? ISSUE_AUTHOR : "someone" },
    ...(index ? { pull_request: {} } : {})
  }));
  const own = { number: 500, state: "open", title: ISSUE_TITLE, user: { login: ISSUE_AUTHOR } };
  const github = fakeGitHub([...others, own]);

  assert.deepEqual(await syncIssue(report(broken), github), { action: "updated", number: 500 });
  assert.equal(others[0].body, undefined);
  assert.equal(others[1].body, undefined);
});

test("escapes report values and limits the table", async () => {
  const github = fakeGitHub();
  const many = Array.from({ length: ROW_LIMIT + 3 }, (_, index) => ({
    url: `https://gone.example/${String(index).padStart(4, "0")}`,
    status: 410,
    sources: ["1", "2", "3", "4", "5", "6"].map((name) => `content/${name}/index.md`)
  }));
  const odd = { url: "https://a.example/|`@user", status: null, code: "ENOTFOUND", error: "x\n| y", sources: ["a`b"] };
  await syncIssue(report(odd, ...many), github);
  const { body } = github.issues[0];

  assert.ok(body.includes("| `https://a.example/\\|'@user` | `x \\| y` | `a'b` |"));
  assert.match(body, /`content\/5\/index\.md`<br>and 1 more \|/);
  assert.match(body, /^4 more are in the uploaded report\.$/m);
  assert.ok(body.length < 65_536, String(body.length));
});

test("does not close the issue on a report without checked links", async () => {
  const github = fakeGitHub();
  await assert.rejects(syncIssue(createExternalLinkReport([]), github), /no checked links/);
  await assert.rejects(syncIssue({}, github), /no checked links/);
  assert.deepEqual(github.calls, []);
});

test("sends the token only to the configured API and reports failures", async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "kb-broken-links-"));
  try {
    const json = path.join(directory, "links.json");
    await writeFile(json, JSON.stringify(report(broken)));
    const requests = [];
    const fetchImpl = async (url, options) => {
      requests.push({ url, ...options });
      return { ok: true, json: async () => (options.method === "GET" ? [] : { number: 7 }) };
    };
    const env = {
      GITHUB_TOKEN: "secret",
      GITHUB_REPOSITORY: "o/r",
      GITHUB_API_URL: "https://api.example",
      GITHUB_SERVER_URL: "https://github.example",
      GITHUB_RUN_ID: "5"
    };

    assert.deepEqual(await run(["--json", json], { env, fetchImpl }), { action: "created", number: 7 });
    assert.deepEqual(
      requests.map(({ method, url }) => `${method} ${url}`),
      [
        "GET https://api.example/repos/o/r/issues?state=open&per_page=100&page=1",
        "POST https://api.example/repos/o/r/issues"
      ]
    );
    assert.equal(requests[1].headers.authorization, "Bearer secret");
    assert.match(JSON.parse(requests[1].body).body, /https:\/\/github\.example\/o\/r\/actions\/runs\/5/);

    await assert.rejects(run(["--json", json], { env: {}, fetchImpl }), /GITHUB_TOKEN is not set/);
    const failing = createApi({ token: "t", repository: "o/r", fetchImpl: async () => ({ ok: false, status: 403 }) });
    await assert.rejects(failing("GET", "/issues?page=1"), /^Error: GitHub answered 403 to GET \/issues$/);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("only the issue step passes the token to a script, on scheduled and manual runs of main", async () => {
  const workflow = await readFile(new URL("../.github/workflows/external-links.yml", import.meta.url), "utf8");
  assert.match(workflow, /^permissions:\n  contents: read\n/m);
  assert.equal(workflow.match(/issues: write/g).length, 1);
  assert.equal(workflow.match(/github\.token|secrets\./g).length, 1);
  assert.match(workflow, /persist-credentials: false/);
  assert.match(workflow, /if: github\.ref == 'refs\/heads\/main'\n\s+run: node scripts\/report-broken-links\.mjs/);
  assert.doesNotMatch(workflow, /pull_request/);
});
