# Knowledge Base (kb)

Just some silly notes digitalized, have fun and feel free to open PR.

Live version of the site is available on [kb.offsec.nl](https://kb.offsec.nl).

## Run Locally?

```plain
git clone https://github.com/crypt0rr/kb
cd kb
npm ci
npm run dev -- --host 127.0.0.1
```

Use the Node.js version in `.node-version`.

## Checks

```plain
npm run check
npm run check:assets
npm run check:content
npm run check:links
npm run check:external-links
npm run audit:known
npm run check:outdated
npm run content:review
npm run content:graph
npm run content:health
npm test
npm run doctor
npm run build
npm run smoke
npm run test:a11y
npm run validate
```

The build renders the Astro site, copies non-Markdown files from `content/`
into `dist/`, generates an asset manifest with SHA256 hashes, and then builds
the Pagefind search index. It also publishes `search.json`, a public page index
with each page's `title`, `description`, `url`, `tags`, `section`, `date`,
`lastReviewed`, `status`, and `platforms`; `status` is `null` when a page does
not set one. The site itself searches with
Pagefind and does not read `search.json`; it is kept as a machine-readable page
list for external tools. Rendered pages take no state from the build clock: the
footer copyright year comes from `SOURCE_DATE_EPOCH` when set and otherwise from
the commit date, so rebuilding the same commit produces identical HTML. Any
content path with a segment that starts with `.` (for example
`tools/x/files/.env` or `tools/.drafts/notes.md`) is private: the build never
renders it as a page, copies it, links it from a `resources` listing, or lists
it in the asset manifest, and `npm run smoke` fails if one appears there.

Files in `content/` cannot replace files of the site. The copy step fails, before
it copies anything, on a file or folder that would replace something in `dist/`,
on a symbolic link, and on a reserved top-level name: one that Cloudflare Pages
acts on, such as `_worker.js`, or that the build writes itself, such as `js`. The
names are listed once, in `src/lib/content-paths.mjs`; add a name there when the
build writes something new. `npm run check:content` reports the same without a
build. Astro empties `dist/` first, so run the whole build again instead of only
the copy step.

Search covers the title, the body and the description of each page. The
description is left out when the title and the body already contain all of its
words, so most search excerpts do not show the same sentence twice. Tag pages
are not indexed.

The search dialog filters by section and by tag; the tag filter lists every
tag with its page count, and each page indexes the same tag labels, so a tag
option always returns the pages it counts. With an empty query, a section or
tag filter alone runs a filter-only search that shows the first 12 matching
pages and the total count; there is no paging yet. The query and filters are
kept in the URL while the dialog is open, and opening a link such as
`/?tag=Docker`, `/?tag=docker` (the `/tags/<slug>/` slug) or `/?section=cve`
opens search with those results; an unknown filter value is dropped from the
URL. Dismissing the dialog with Escape, the close button or a click outside it
removes them from the URL. Following a result leaves the dialog open and the URL
as it is, so Back returns to the search. When Pagefind cannot be loaded, the
dialog shows "search unavailable" and tries again on the next search or when it
is opened again.

The query input is a combobox: focus stays in it while the arrow keys move the
active result (`aria-activedescendant`), and Enter opens the active result, or
the first one when no arrow key was used. Results are links with the `option`
role, so they can still be opened in a new tab or reached with Tab. Only the
status line above them is a live region. Changing the query or a filter removes
the old results at once. The pure search helpers live in
`static/js/kb-search.js`.

The menu shows three levels. The entry of the current page is marked at build time
with `aria-current="page"`; a page that is deeper marks its nearest parent in the
menu with `aria-current="true"`. `static/js/kb-app.js` scrolls the menu to that
entry. On a narrow screen the menu opens over the page: that entry, or else the logo,
takes focus, the page behind it cannot be used, and Escape, the menu button or a
click outside the menu closes it.

Printed pages use dark text on white, wrap code and tables that would scroll on
the screen, and leave out the menu, the buttons, the contents list, the previous
and next links and "Explore from here".

The supported angle shortcodes are rendered through the static page pipeline:
`youtube` embeds use the privacy-preserving `youtube-nocookie.com` host and
`gist` renders as a CSP-safe link to GitHub. The content checker validates the
required identifiers for both forms.

The renderer, the checks, and the content graph read shortcodes with one parser
(`src/lib/shortcodes.mjs`). A `{{%` or `{{<` that does not start a shortcode the
renderer can expand, such as a `notice` with a title or an unquoted attribute
value, fails `npm run check:content` with its file and line, and also fails the
build. Quoted attribute values may contain braces, so `pattern="v[0-9]{2}"`
works. Shortcode-like text in fenced or indented code blocks and inline code
stays literal and is not checked, so show examples and template-injection
payloads as code.

`npm run check:content` validates frontmatter, shortcodes, references, and
downloadable content assets. Every non-Markdown file under `content/` must be
used by a page: shown, linked, or listed by a `resources` or `attachments`
shortcode. Delete a file that is no longer used, or list it in
`scripts/content-policy.json` with the reason why it stays. In turn, every such
shortcode on a published page must match at least one file. HTML files fail,
because the site's Content-Security-Policy breaks them; offer them as a zip.
File names that Windows cannot store fail too. The check also
fails on any dot-segment file under `content/` other than `.gitkeep` and
`.DS_Store` files and the git-ignored `.rumdl_cache` lint cache directory, so an
accidentally committed `.env`, credential file, or dot-directory page fails CI.
Markdown images and raw HTML `src`, `srcset`, and `poster` attributes must not
use sources that resolve to another origin, such as absolute `http(s)://` or
protocol-relative `//` URLs: the deployed CSP only allows same-origin media
(`img-src 'self' data:`, `media-src 'self'`), so browsers would block them.
Mirror the file into the page's `images/` directory and reference it
relatively. Raw HTML in a page may only use the elements listed in
`src/lib/raw-html.mjs`, the same list the smoke test applies to the built
articles, and no `<iframe>`. So `<script>`, `<meta>`, `<form>`, `<svg>` and the
like fail, and so do `on*` attributes, `javascript:` URLs, tags and comments that
are not closed, and code such as `<?php ... ?>`, which browsers hide as a comment.
Use the `youtube` and `gist` shortcodes for embeds. Code blocks, text inside raw
HTML, and attributes such as `data-src` are ignored.

An image on a page may be at most 1 MB, and `npm run smoke` fails when one page
loads more than 2 MB of images together (`src/lib/page-images.mjs`). Save
screenshots as WebP, at most 1,800 pixels wide. Use a short WebM clip instead of
a large GIF, because a clip only loads when the reader starts it:

```html
<video controls muted loop playsinline preload="none" width="800" height="500"
       poster="images/demo.webp" aria-label="What the clip shows">
    <source src="images/demo.webm" type="video/webm">
</video>
```

Link to a very large image, such as a mind map, from a smaller preview.

`ref` shortcodes must resolve to exactly one published (non-draft) page; a
basename that matches several equally close pages is reported as ambiguous and
needs a path. Drafts are not rendered, so their own refs may also point at
other drafts. The build also fails on an unresolved `ref`.
`npm run check:links` validates internal Markdown links, anchors, images, and
downloadable assets. External links are inventoried without network calls.
Link to a page by its address, such as `../nmap/`, or with `ref`. A relative link
starts at the address of the page, like in a browser: for a page stored as
`tools/note.md` that is `/tools/note/`, so its images and downloads belong in
`tools/note/`. The site has no `.md` files, so a link to one fails, and so does a
link to a `.html` file that only matches a page. An anchor must match the id
exactly; only the fragment of a `ref` is turned into a slug first, as the
renderer does. `README.md` is read on GitHub, so it may link to any file in the
repository.
The renderer, both checks, and the content graph share one slug, `ref`, and
heading-anchor resolver (`src/lib/links.mjs`), and expand `ref` shortcodes in
headings before deriving ids, so an anchor that passes the check is the id the
page renders, including `-1` suffixes for repeated headings.
`notice` bodies are ordinary Markdown, so code blocks and other shortcodes work
inside them.
Every shortcode except `ref` renders as a block of its own, so Markdown directly
before or after it needs no blank line. To keep one inside a list item or quote,
indent or quote its line like the rest of that item.
A page with eight or more headings gets a collapsed contents list above its text
(`src/lib/page-outline.mjs`). It is made from the rendered headings, and
`npm run smoke` checks that every such page has the list and that its links match
the headings. The page header already shows the `description`, so a first
paragraph with the same words is left out, unless it has a link or an image.
Search then uses the description from the header. A horizontal rule at the start
of a page is hidden.
"Explore from here" at the bottom shows pages that link to each other, the
parent section and its children, and then pages with a shared tag. A tag that a
section with more than eight pages gives to all of them, such as `Other` or
`Windows`, does not count, because it says nothing about the page. Give a page
its own tags to connect it to related pages. "Same section" is only used in
sections of up to nine pages, for pages that share no tag.
Fenced code is syntax highlighted at build time with highlight.js
(`src/lib/highlight.mjs`), so pages ship no highlighting script. Only fences
labelled with a known language are highlighted (`bash`/`sh`, `shell`,
`powershell`/`ps1`, `cmd`/`bat`/`batch`, `yaml`, `html`/`xml`, `c`, `cpp`,
`json`, `python`, `javascript`, `ini`, `sql`, `diff` and their highlight.js
aliases, case-insensitively); the language is never guessed, so `plain`,
unlabelled and unknown fences stay plain escaped text. Fences over 20,000
characters or with a 1,000-character unbroken word run (shellcode, blob dumps)
also stay plain, because highlighting them would stall the build. The output is `hljs-*` class spans
styled by `src/styles/global.css`, never inline `style` attributes, which the
CSP (`style-src 'self'`) would block. For the same reason, Markdown table
column alignment (`:---`, `:---:`, `---:`) renders as
`align-left`/`align-center`/`align-right` classes
instead of markdown-it's inline `text-align` styles, and `npm run smoke` fails
if any generated page contains an inline `style` attribute.
The renderer puts every table in a container that scrolls when the table is wider
than the page, and that takes focus so the arrow keys can scroll it. With
JavaScript, only a table or code block that scrolls is a tab stop.
`static/js/kb-app.js` adds a copy button that copies the exact fence text without
its final newline, so a pasted command does not run at once. A block that starts
with a `$` prompt gets a second button that copies only the commands, without the
prompts and the output. A `#` prompt only counts when the line does not look like
a comment. `static/js/kb-commands.js` finds the commands and gives up when a command
clearly goes on without a backslash, such as with a here-document or an open quote.
The buttons sit next to the block, so they stay in its corner while the code scrolls.
`npm run validate` runs the full local validation gate. It leaves out the
dependency audit; run `npm run audit:known` as well when you change dependencies.

`npm test` runs focused parser and content-contract tests. Tests against the
real `content/` tree assert invariants derived from the files and frontmatter
rather than fixed page counts, so adding a page or a `lastReviewed` date does
not require test changes. `npm run smoke` checks the built `dist/` output,
including that no trust-ledger state appears in any generated HTML page or in
`search.json`, and that `/commands/` lists its pages.
It also fails when an article still shows Markdown as text or lost text to it
(`src/lib/leftover-markdown.mjs`): an unknown HTML element such as `<target>`, a
raw link, a stray backtick, an emoji code such as `:x:`, a `[x]` marker, or a
leftover shortcode. Code is ignored, so write placeholders as inline code or as
`&lt;target&gt;`.
`npm run doctor` checks the Node.js version, required project paths, and local
npm availability. A different Node.js major version than `.node-version` fails;
a minor or patch difference only prints a warning. CI installs the exact pinned
version.
`npm run test:a11y` builds the deployable static site, serves it with
`scripts/serve-dist.mjs`, and runs every Playwright spec in `tests/`: the
Axe smoke suite (WCAG 2.1 A and AA rules) against representative routes at desktop
and phone width, and keyboard interactions,
`tests/search-filters.spec.mjs` (filter-only search, and tag filter options
that match the built Pagefind index),
`tests/search-dialog.spec.mjs` (what a query finds, keyboard and screen reader
use of the results, the URL after closing search or following a result, and
recovery from a failed Pagefind load),
`tests/code-highlighting.spec.mjs` (highlighted code is themed and the copy
buttons copy the original fence text or its commands),
`tests/layout.spec.mjs` (scrolling code blocks, pages that fit a phone, the menu
entry of the current page, and print), plus
`tests/security-headers.spec.mjs`. The `Browser accessibility smoke tests`
workflow runs the same check on pull requests, pushes to `main`, and manual
dispatches. For a first local run, install the test browser once with
`npx playwright install chromium`.

`src/pages/404.astro` becomes `dist/404.html`. Cloudflare Pages shows it with
status 404 for every unknown address; without that file it would answer with the
home page and status 200, so `npm run smoke` requires it.

`scripts/serve-dist.mjs` is a dependency-free static server for `dist/` that
applies the response headers from `dist/_headers` (falling back to
`public/_headers`) using the Cloudflare Pages `_headers` syntax, so browser
tests run under the production CSP and cross-origin policies; Astro Preview
ignores `_headers`. It serves `/x/` as `/x/index.html`, redirects
directories without a trailing slash (keeping the query string), returns `404`
for missing files and for `_headers`, `_redirects`, and `_routes.json`, and
refuses paths outside the served directory. An unreadable file returns `500`
without stopping the server. Run it directly with
`node scripts/serve-dist.mjs --host 127.0.0.1 --port 4321 --dir dist`.
Playwright starts it on `PLAYWRIGHT_PORT` (default `4321`); set a different
port when another local server already uses the default. The security spec
checks that the served policy headers match `public/_headers` exactly, fails on
CSP violations, "Refused to" console messages, and `ERR_BLOCKED_BY_RESPONSE`
requests on the accessibility suite's representative routes and the pages with
mirrored images, checks that
Pagefind search works under the CSP, and loads the YouTube embed against a
local stub that mirrors YouTube's cross-origin headers. All other third-party
requests are blocked, so the suite needs no internet access.

`npm run check:external-links` checks the external links readers can follow
and writes Markdown plus complete JSON reports under `.reports/`. It renders
every page with the site's renderer, and `README.md` with the same markdown-it
setup, and collects the `http(s)` `href` and `src` targets outside `<pre>` and
`<code>`: linkified bare URLs in prose count, examples in code blocks and
inline code are ignored. The exception is a line in a code block with a download
command (`git clone`, `curl`, `wget`, `iwr`, `pipx install` and similar): its
addresses on `github.com`, `raw.githubusercontent.com` and the gist hosts are
checked, because readers run what they download from there. A repository that is
also linked, or that appears with and without `.git`, is checked once. URLs whose host is private, reserved, loopback,
link-local or unspecified (`10/8`, `172.16/12`, `192.168/16`, `127/8`,
`169.254/16`, `0.0.0.0`, `::1`, `fc00::/7`, `fe80::/10` and similar),
`localhost`, `*.local` and the other reserved names (`.test`, `.invalid`,
`.example`, `.localhost`, `.internal`), `example.com`/`.org`/`.net` and their
subdomains, a single label such as `http://target/`, placeholder characters
(`{}`, `<>`, `$`, `*`), or embedded credentials (`user:pass@`) are listed as
skipped instead of requested.

Each URL is requested with `HEAD` and, when the server answers 400, 401, 403,
404, 405 or 501 or drops the connection, again with `GET`, using the honest
user agent `kb-external-link-check/2.0`. At most 8 requests are in flight
(`--concurrency`) and at most 2 per host (`--host-concurrency`). HTTP 408, 429
and 5xx responses, timeouts (`--timeout`, default 10000 ms) and network errors
are retried twice (`--retries`). Each address of a dual-stack host gets 2.5 s
to connect, so an unreachable IPv6 route does not cut the attempt short, and a
connection timeout is reported apart from a request timeout. A `Retry-After`
header (seconds or HTTP date) is honoured, otherwise the wait doubles from 1 s,
and every wait is capped at 60 s. A 429 or 503 pauses the whole host for that
wait, and each 429 also doubles a minimum gap between request starts to that
host (1 s up to 8 s), so a throttling site such as `linux.die.net` is crawled
more slowly instead of being reported. A host that answered other requests in
the same run but then refuses a connection is rate limiting (the Internet
Archive does this), so it is slowed down the same way. Once 3 links in a row on
one host end with 429, 503, a timeout or such a refusal, the host's remaining
links are not requested and are reported with that reason. A refusal only
counts against the link's own host; one from a redirect target on another host
stays a broken link. No request starts after `--max-duration` seconds (default
1200, 20 minutes); links still waiting then are reported as not checked, so the
run always finishes and writes its reports within the workflow's time limit.
Redirects are followed by hand (up to 20); a redirect to a host that would be
skipped, such as a private address, is reported instead of
requested. Every result is classified as:

- `ok`: 2xx or 3xx after redirects.
- `broken`: 404 or 410, a DNS failure that persists after retries, a connection
  refused by a host that answered no request in the run, or an invalid TLS
  certificate. Only these are definite failures.
- `unreachable`: timeouts and 5xx after retries, other 4xx responses, other
  network errors, redirects to skipped hosts, and links not checked because
  of the time budget or an unavailable host; usually temporary.
- `blocked`: 401, 402, 403, 451, non-standard codes of 600 and above (such as
  LinkedIn's 999), 429 after retries, connections refused by a host that
  answered other requests in the run, and links not checked because their host
  kept answering 429 or refusing connections; the site refuses or throttles
  automated requests, so check it in a browser.

The JSON report (`version: 2`) has per-class counts and the number of links
not requested (`notChecked`) in `summary`, and for each URL its `class`,
`status` or `error`, number of `attempts` (0 when not requested), and the
`sources` (files) that contain it, plus the skipped URLs with their reason and
sources. The Markdown report shows the counts, the top hosts per class, every
broken link with its source files, and the first 50 unreachable and blocked
links; the job summary shows the counts, the top hosts, the first 50 broken
links and the first 10 unreachable and blocked links. A full run takes 8 to 13
minutes, mostly spent waiting on throttled hosts. The scheduled and manual
`Check external links` workflow installs the dependencies, uploads both
reports, and writes the summary to the GitHub job summary. On `main` it also
runs `scripts/report-broken-links.mjs`, which keeps one GitHub issue called
"Broken external links" with every **broken** link and the files that use it. The
issue is created when the first link breaks, updated by every run, and closed
when none are left. New links also get a comment, because GitHub does not notify
anyone about an edited issue. A listed link stays on the list while its host
refuses the check. No other script gets the token that can write issues. The check
remains report-only: it exits 0 whenever the run itself succeeds, so a broken
external URL does not block content builds.

`npm run content:review` scans all publishable pages and writes a maintainer-only
review queue to `.reports/content-review.md` plus a complete JSON report at
`.reports/content-review.json`. It always reports missing `lastReviewed` values,
marks pages stale when their effective review date is more than 12 months old,
and never changes frontmatter or fails a content build. The report uses the same
effective metadata index as the site and includes field provenance plus a
deterministic priority score, so inherited metadata cannot silently diverge
between the site and maintenance checks. The freshness queue is maintainer-only
and is not rendered on the public site; pages only show their own `date`,
`lastReviewed`, `status`, and `platforms` values. Reports use non-strict mode to
record malformed cascade metadata for maintainers, while the site remains
strict. The scheduled `Content freshness review` workflow uploads the same
reports weekly and adds a summary to the workflow run. Markdown shows the oldest
100 queue entries by default (`--limit` changes this); JSON contains the
complete corpus, field provenance, and priority data for future tooling.
Next to the reviewed and missing counts, the report shows how many pages were
reviewed in the last 90 days (`--recent-days` changes the window) and the date
the window starts. The window counts the report date itself, so 90 days runs
from 89 days before the report date through the report date, and
`--recent-days 1` counts only reviews dated on the report date. A review dated
after the report date is a data error and does not count as recent. The window only feeds this trend count; it does not
change staleness, sorting, or priority scores.

`npm run content:graph` builds the same canonical page index into a deterministic
relationship report at `.reports/content-graph.md` and a complete
`.reports/content-graph.json`. It includes explicit Markdown and `ref` shortcode
references, incoming/outgoing counts, and pages without explicit references.
Those pages are not necessarily disconnected: the site still provides hierarchy
and shared-tag navigation. The weekly content review workflow uploads both graph
formats alongside the freshness queue.

`npm run content:health` produces the maintainer-only Content Trust Ledger at
`.reports/content-health.md` and `.reports/content-health.json`. It combines the
freshness queue with metadata provenance, missing link/anchor/asset findings, and
explicit graph context into four derived states: **Verified**, **Review due**,
**Repair needed**, and **Context light**. The Markdown report shows the highest
priority 100 pages; JSON contains the complete corpus. The ledger is report-only:
it never backfills frontmatter or fails a content change solely because a page is
due for review. Its states depend on the date the report runs, so the ledger is
not rendered on the public site, in the Pagefind filters, or in `search.json`.
External and protocol URLs are inventoried but are not treated as broken
internal targets. The ledger also counts images whose alternative text is only a
placeholder such as `Example`; write what the image shows instead, because
screen readers read that text aloud. The scheduled `Content freshness review`
workflow runs this command weekly or on manual dispatch and uploads both report
formats.
Like the review queue, the ledger summary reports pages reviewed in the last
90 days and accepts `--recent-days`.

Content pages may optionally define `lastReviewed` (`YYYY-MM-DD`), `status`
(`active`, `deprecated`, or `archived`), and `platforms` (a string or list of
strings). These fields power freshness and compatibility hints without being
required for existing pages.

A page shows its `date` as "Added" and its `lastReviewed` as "Reviewed", and
publishes them as `article:published_time` and `article:modified_time`. `date` is
the day the page was added, so it never counts as a change. `npm run smoke`
compares the dates of every page with `search.json`.

`draft: true` keeps a page off the site, and `hidden: true` keeps it out of the
menu, the section listings, and the related pages. Only the booleans `true` and
`false` work, so `npm run check:content` fails on a value such as `yes` or
`"true"`. It also fails on a field name in the wrong case, such as `Description`,
which the site would ignore. The same goes for a `cascade`. The files of a draft
page, such as its images and downloads, are published anyway, so do not commit
files that must stay private.

Section `_index.md` files may also define a `cascade` mapping. Its metadata is
inherited by descendant pages unless a closer section or the page itself
provides an explicit value. This preserves the existing Hugo-style taxonomy
without rewriting content frontmatter. The content checker validates cascade
values, including the legacy `tags= [...]` form, and the site normalizes known
tag aliases such as `Wirehark` to `Wireshark`.

`scripts/download-sources.json` records the SHA-256 hash, source, version, and
licence of every executable, script, and archive under `content/`; only plain
data such as images, text, and video needs no entry. `npm run check:content`
fails when such a file is not listed or its content differs from the recorded
hash, and the message shows the hash to record. It works offline and does not
check the file against its source, so when you add or replace a download:

- take it from the project's own release page and use that direct address as
  `source`, so anyone can download it again and compare the hash. If the file
  is part of an archive at that address, name it in `member`;
- use `own` for files made for this site, such as example output from the lab;
- use `unknown` when no identical public copy exists, and say in `note` what is
  known about the file;
- take the licence from the project itself, and prefer a link over a copy when
  it does not allow redistribution.

Files under `content/**/files/` are published with exactly the bytes in git;
`.gitattributes` turns off line ending conversion for them. If the check reports a
file you did not change after updating an old clone, delete it and run
`git restore` on it once.
The source, version, and licence are also published in `asset-manifest.json`.

The site does not host the Sysinternals tools. Their licence does not allow
publishing them for others to copy, and Microsoft's
[licensing FAQ](https://learn.microsoft.com/en-us/sysinternals/license-faq)
answers "No" to distributing them on a website. Link to
`https://live.sysinternals.com/` instead. `public/_redirects` sends the old
download addresses there.

## Reviewing Content

Reviews are recorded one batch at a time by a maintainer who actually checked
the pages:

1. Pick a batch. The `cve` section has the highest section weight in the review
   priority, so it is a good place to start; otherwise take the top entries of
   the latest `Content freshness review` run (download the
   `content-review-queue` artifact, or run `npm run content:review` locally and
   open `.reports/content-review.md`).

2. Review each page: check that commands, versions, links, and advisories are
   still accurate, and fix what is not.
   Give multi-line commands and PowerShell blocks a language label such as
   `bash`, `powershell` or `shell`. Leave single commands and tool output
   `plain`.

3. Record the review:

   ```plain
   npm run content:mark-reviewed -- content/cve/cve-2021-44228 content/cve/cve-2022-0847/index.md
   npm run content:mark-reviewed -- content/tools/networking/nmap --date 2026-10-01
   npm run content:mark-reviewed -- content/cve/cve-2021-44228 --dry-run
   ```

   Paths are relative to the repository root and may be a page's `index.md`,
   `_index.md`, or `<name>.md` file, or a page directory (resolved to its
   `index.md` or `_index.md`). Paths outside `content/`, private dot-segment
   paths, non-Markdown files, and missing files are rejected. `--date` defaults
   to today in UTC and must be a real `YYYY-MM-DD` date that is not in the
   future. The command sets or replaces the page's top-level `lastReviewed`
   field (creating frontmatter if the page has none) with a single inserted or
   replaced line, so other keys, their order and quoting, comments, the body,
   LF or CRLF line endings, and a BOM stay byte-for-byte identical. Each edit is
   re-parsed and must yield the original frontmatter plus the new date; if any
   path or page fails, no file is written. `--dry-run` prints the per-file
   summary without writing. Marking a section's `_index.md` reviews only that
   section page, not its descendants.

4. Commit the reviewed pages with their fixes and open a pull request.

After the change is merged, the next weekly `Content freshness review` run (or
a manual dispatch) shows the batch in the job summary: `Missing lastReviewed`
drops, and `Reviewed: N (M in the last 90 days)` rises in both the review queue
and the trust ledger summaries. Reviewed pages leave the queue until their
review date is more than 12 months old.

Do not seed `lastReviewed` through a section `cascade` or set it on pages that
were not checked. A cascaded or bulk date would mark every descendant as
reviewed without anyone reading it, fabricating the very signal the queue
relies on and hiding stale pages for a year.

## Deployment

The site is a Cloudflare Pages project named `kbpublic`, connected to this
repository through Cloudflare's GitHub app. No GitHub workflow deploys it. The
build settings, such as the build command and output directory, are in the
Cloudflare dashboard and not in this repository.

- Every pull request from a branch in this repository gets a preview deployment,
  reported as the check `Cloudflare Pages`. Pull requests from forks do not.
- A merge to `main` is deployed to production automatically.

The GitHub check `build` is required on `main`, so a pull request with a failing
build or smoke test cannot be merged. That is the only gate: Cloudflare does not
wait for GitHub checks and deploys whatever is on `main`. The build workflow
runs on every pull request, also when only the README changes, because GitHub
keeps a required check pending when a path filter skips it. A new push to a pull
request cancels its outdated workflow runs; runs on `main` are never cancelled.

To roll back, revert the pull request. For a faster rollback, open the project
in the Cloudflare dashboard, go to **Deployments**, and choose **Rollback to
this deployment** for an earlier production deployment. The next merge to `main`
deploys again, so revert the change in the repository too.

## Security Notes

`npm run audit:known` expects a clean `npm audit` result and fails on any
reported vulnerability. It is not part of the build gate, so a new advisory
does not fail unrelated pull requests. The `audit` job of the `Dependency
freshness report` workflow runs it weekly, on manual dispatch, and on pull
requests that change `package.json`, `package-lock.json`, or `.npmrc`. It reads
only the lockfile, so it needs no installed packages. Keep Astro/Vite updated
through Renovate and review dependency advisories before adding any exception.
GitHub Actions are pinned to reviewed commit SHAs; Renovate keeps those pins
current.

`.npmrc` limits what a compromised npm release can do:

- `min-release-age=3` makes npm skip versions published less than three days
  ago whenever it picks a version. npm 11.10.0 added this setting; older
  versions ignore it, some with a warning. `npm ci` installs what
  `package-lock.json` lists and does not check the age. Renovate waits three
  days as well before it proposes a new npm version.
- `ignore-scripts=true` stops install scripts of dependencies. npm also skips
  `pre` and `post` hooks of the scripts in `package.json`, so call every step by
  name; `npm test` fails when a hook is added. Only `fsevents` (macOS) has an
  install script, and it ships a prebuilt binary, so nothing needs an
  `allowScripts` approval.

Renovate does not delay security updates. To install another urgent fix within
those three days, set the version in `package.json` (or in `overrides` for an
indirect dependency), exempt that package for one command (npm 11.17.0 or
later), and commit the updated lockfile. Repeat the option for dependencies of
the fix that are just as new.

```plain
npm install --min-release-age-exclude=<package>
```

Three `overrides` in `package.json` force a package past the range its parents
declare:

- `css-what`: SVGO and css-select still ask for `^7.0.0`, but the fixes for
  GHSA-4x64-245j-54h4, GHSA-2xp8-p559-r942, and GHSA-9j36-46c5-8qff are only in
  8.1.0.
- `domutils`: css-select asks for `^3.2.2`, which has no patched release. The
  fixes for GHSA-67qx-9g9r-35qr, GHSA-42h4-gpjh-8xhf, and four other advisories
  are in 4.1.0.
- `volar-service-yaml`: the Astro language server used to pin 0.0.70, which
  pulled in `yaml` 2.7.1 with GHSA-48c2-rrv3-qjmp. It has since moved to 0.0.71,
  which has the fix, so this override can be dropped with a later update.

Remove an override as soon as the parents ask for a fixed version themselves.

`npm run check:outdated` lists dependency updates allowed by the declared
ranges (and fails when any exist) plus newer versions outside those ranges.
Versions that `min-release-age` still holds back are left out, and so is the
older version that npm offers for a package installed before that age. The check
is not part of the build gate, so pull requests do not depend on npm registry
state. The scheduled `Dependency freshness report` workflow runs it weekly or on
manual dispatch and writes both lists to the job summary
(`--summary-file <path>` appends the same Markdown summary locally).

`public/_headers` defines the deployed response headers, including a
self-only Content Security Policy. Images and media are served from the site
itself rather than allowlisting third-party hosts, so visitors' IP addresses
and referrers are not sent to image hosts and local copies survive upstream
link rot.

The stylesheet and most Pagefind files have a hash of their content in their
name, so browsers may keep them for a day. All other files keep Cloudflare's
default and are checked again on every visit or after a few hours.
`npm run smoke` fails when a cache rule matches a file without a hash, or no
file at all.

The site does not send `Cross-Origin-Embedder-Policy`. The only third-party
frame, the `youtube` shortcode's `youtube-nocookie.com` embed, sends
`Cross-Origin-Resource-Policy: cross-origin` but only a report-only COEP, so
Chromium blocks the iframe (`ERR_BLOCKED_BY_RESPONSE`) under an enforced
`credentialless` or `require-corp` policy. Nothing on the site needs
cross-origin isolation (no `SharedArrayBuffer` or `crossOriginIsolated` use in
the site scripts or Pagefind), so COEP was removed instead of adding
workarounds. `Cross-Origin-Opener-Policy` and `Cross-Origin-Resource-Policy`
stay in place. `tests/security-headers.spec.mjs` and `npm test` guard this.

## Contributing

[CONTRIBUTING.md](CONTRIBUTING.md) has a page template, the writing rules, and
the commands to run before you open a pull request.

## License

[GNU GPLv3](LICENSE)

Third-party downloads keep their own licences. They are listed in
`scripts/download-sources.json` and in the published `asset-manifest.json`.
