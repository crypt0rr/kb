import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { descriptionAddsWords, renderPage } from "../src/lib/content.ts";
import { buildContentIndex } from "../src/lib/content-index.mjs";
import { parseFrontmatter } from "../src/lib/frontmatter.mjs";
import { MAX_HIGHLIGHT_LENGTH, highlightCode, highlightLanguage } from "../src/lib/highlight.mjs";
import { collectAnchors, createMarkdown, createRefIndex } from "../src/lib/links.mjs";
import { findRawHtmlProblems } from "../src/lib/raw-html.mjs";
import { isValidYoutubeId, parseGistReference } from "../src/lib/shortcodes.mjs";
import { contentRoot, walkMarkdownFiles } from "./helpers/corpus.mjs";

function page(body) {
  return { body };
}

function fence(language, code) {
  return ["```" + language, code, "```"].join("\n");
}

function stripSpans(html) {
  return html.replace(/<\/?span[^>]*>/g, "");
}

// What a browser's innerText yields for highlighted code: tags dropped and the
// entities markdown-it/highlight.js emit decoded.
function codeText(html) {
  return stripSpans(html)
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'")
    .replace(/&amp;/g, "&");
}

test("renders GitHub Gist shortcodes as CSP-safe links", () => {
  const html = renderPage(page("{{< gist crypt0rr 29ed56a74c73f95f2ba0b99f1b675c1c >}}"));

  assert.match(html, /class="gist-embed"/);
  assert.match(html, /https:\/\/gist\.github\.com\/crypt0rr\/29ed56a74c73f95f2ba0b99f1b675c1c/);
  assert.match(html, />View GitHub Gist<\/a>/);
  assert.doesNotMatch(html, /\{\{/);
});

test("renders YouTube shortcodes with the privacy-preserving host", () => {
  const html = renderPage(page("{{< youtube QWZ_LjzT39k >}}"));

  assert.match(html, /https:\/\/www\.youtube-nocookie\.com\/embed\/QWZ_LjzT39k/);
  assert.match(html, /referrerpolicy="strict-origin-when-cross-origin"/);
  assert.doesNotMatch(html, /\{\{/);
});

test("allows the rendered YouTube origin in the deployment policy", async () => {
  const headers = await readFile(new URL("../public/_headers", import.meta.url), "utf8");

  assert.match(headers, /frame-src[^\n]*https:\/\/www\.youtube-nocookie\.com/);
});

test("does not enforce a cross-origin embedder policy that blocks the YouTube embed", async () => {
  const headers = await readFile(new URL("../public/_headers", import.meta.url), "utf8");

  // youtube-nocookie.com only sends a report-only COEP, so any enforced COEP on
  // the embedding page makes Chromium refuse the iframe (ERR_BLOCKED_BY_RESPONSE).
  // tests/security-headers.spec.mjs proves this in a browser.
  assert.doesNotMatch(headers, /^\s*Cross-Origin-Embedder-Policy\s*:/im);
});

test("shares shortcode argument validation between checks and rendering", () => {
  assert.equal(isValidYoutubeId("QWZ_LjzT39k"), true);
  assert.equal(isValidYoutubeId("javascript:alert(1)"), false);
  assert.deepEqual(parseGistReference("crypt0rr 29ed56a74c73f95f2ba0b99f1b675c1c"), {
    owner: "crypt0rr",
    gistId: "29ed56a74c73f95f2ba0b99f1b675c1c"
  });
  assert.equal(parseGistReference("crypt0rr"), null);
  assert.equal(parseGistReference("crypt0rr \" onerror=alert(1)"), null);
});

test("throws on unresolved refs instead of emitting an empty link", () => {
  assert.throws(
    () =>
      renderPage({
        ...page('[Missing]({{< ref "no-such-page-anywhere" >}})'),
        relativeFile: "fixtures/missing-ref.md"
      }),
    /fixtures\/missing-ref\.md: unresolved ref "no-such-page-anywhere"/
  );
});

test("parses notice bodies in the main pass so code blocks keep blank lines", () => {
  const html = renderPage(
    page(
      [
        "{{% notice info %}}",
        "```bash",
        "echo one",
        "",
        "# comment",
        "echo two",
        "```",
        "{{% /notice %}}"
      ].join("\n")
    )
  );

  assert.equal(html.match(/<pre>/g)?.length, 1);
  assert.match(html, /^<aside class="notice notice-info">/);
  assert.match(stripSpans(html), /# comment\necho two\n<\/code><\/pre>\n<\/aside>/);
  assert.doesNotMatch(html, /<h1/);
});

test("resolves shortcodes nested inside notices", () => {
  const html = renderPage(
    page('{{% notice warning %}}\nSee [awk]({{< ref "awk" >}}).\n{{% /notice %}}')
  );

  assert.match(html, /<aside class="notice notice-warning">/);
  assert.match(html, /<a href="\/commands\/unix\/awk\/">awk<\/a>/);
  assert.doesNotMatch(html, /\{\{|&lt;/);
});

test("fails on a shortcode it cannot parse instead of dropping it", () => {
  const cases = [
    '{{% notice warning "Careful" %}}\nText\n{{% /notice %}}',
    "{{% notice info }}\nText\n{{% /notice %}}",
    "{{% children depth=1 %}}",
    "{{% youtube QWZ_LjzT39k %}}",
    "{{< figure src=x.png >}}",
    "{{% children"
  ];

  for (const body of cases) {
    assert.throws(
      () => renderPage({ ...page(`Intro\n\n${body}`), relativeFile: "fixtures/broken.md" }),
      /^Error: fixtures\/broken\.md: .*shortcode \{\{[%<]/,
      body
    );
  }
});

test("keeps shortcode-like text in code literal, and the text between payloads", () => {
  const html = renderPage(
    page(
      [
        "```plain",
        "{{<svg/onload=alert(1)>",
        '{{% notice info "x" %}}',
        "```",
        "",
        'Between `{{< ref "awk" >}}` and [`{{%`]({{< ref "awk" >}}) stays.',
        "",
        "| Payload |",
        "| ------- |",
        "| `{{% children %}}` |",
        "",
        "    {{% children depth=1 %}}",
        "",
        "```bash",
        '{{< ref "no-such-page" >}} {{7*7%}} >}}',
        "```"
      ].join("\n")
    )
  );
  const text = codeText(html);

  assert.match(text, /\{\{<svg\/onload=alert\(1\)>\n\{\{% notice info "x" %\}\}\n/);
  assert.match(html, /<p>Between <code>\{\{&lt; ref &quot;awk&quot; &gt;\}\}<\/code> and /);
  assert.match(html, /<a href="\/commands\/unix\/awk\/"><code>\{\{%<\/code><\/a> stays\.<\/p>/);
  assert.match(html, /<td><code>\{\{% children %\}\}<\/code><\/td>/);
  assert.match(html, /<pre><code>\{\{% children depth=1 %\}\}\n<\/code><\/pre>/);
  assert.match(text, /\{\{< ref "no-such-page" >\}\} \{\{7\*7%\}\} >\}\}\n/);
});

test("lists resources whose pattern contains braces", async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "kb-render-resources-"));

  try {
    await mkdir(path.join(directory, "files"));
    await writeFile(path.join(directory, "files", "tool-10.zip"), "a");
    await writeFile(path.join(directory, "files", "tool-7.zip"), "b");
    const html = renderPage({
      ...page('{{% resources title="50%}} {{off" pattern="tool-[0-9]{2}\\.zip" /%}}'),
      url: "/fixture/",
      slug: path.relative(contentRoot, directory)
    });

    assert.match(html, /<section class="resources"><h2>50%\}\} \{\{off<\/h2>/);
    assert.match(html, /<a href="\/fixture\/files\/tool-10\.zip">/);
    assert.doesNotMatch(html, /tool-7/);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("renders Markdown directly around block shortcodes", async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "kb-render-blocks-"));

  try {
    await mkdir(path.join(directory, "files"));
    await writeFile(path.join(directory, "files", "tool.zip"), "a");
    const fixture = {
      url: "/fixture/",
      slug: path.relative(contentRoot, directory),
      children: [{ url: "/fixture/child/", title: "Child", frontmatter: {}, children: [] }]
    };
    const blocks = {
      resources: "{{% resources %}}",
      children: "{{% children %}}",
      youtube: "{{< youtube QWZ_LjzT39k >}}",
      gist: "{{< gist crypt0rr 29ed56a74c73f95f2ba0b99f1b675c1c >}}"
    };

    for (const [name, block] of Object.entries(blocks)) {
      const html = renderPage({ ...fixture, ...page(`Before ${block}\n## After\n[Link](x)`) });

      assert.match(html, /^<p>Before<\/p>\n<(section|ul|div|p) class=/, name);
      assert.match(html, /<h2 id="after"/, name);
      assert.match(html, /<p><a href="x">Link<\/a><\/p>\n$/, name);
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("lists visible children down to the requested depth", () => {
  const child = (name, extra = {}) => ({
    url: `/fixture/${name}/`,
    title: name,
    description: `About ${name}`,
    frontmatter: {},
    children: [],
    ...extra
  });
  const children = [
    child("a", { children: [child("a/b"), child("a/hidden", { frontmatter: { hidden: true } })] }),
    child("hidden", { frontmatter: { hidden: true } }),
    child("c")
  ];
  const links = (shortcode) =>
    [...renderPage({ ...page(shortcode), children }).matchAll(/<a href="([^"]*)"/g)].map(([, href]) => href);

  assert.deepEqual(links("{{% children %}}"), ["/fixture/a/", "/fixture/c/"]);
  assert.deepEqual(links('{{% children depth="2" %}}'), ["/fixture/a/", "/fixture/a/b/", "/fixture/c/"]);
  assert.doesNotMatch(renderPage({ ...page("{{% children %}}"), children }), /About/);
  assert.match(renderPage({ ...page('{{% children description="true" %}}'), children }), /<p>About a<\/p>/);
});

test("keeps block shortcodes inside their list item or quote", () => {
  const gist = "{{< gist crypt0rr 29ed56a74c73f95f2ba0b99f1b675c1c >}}";
  const cases = [
    [`1. Step\n\n   ${gist}\n\n   Run \`x\`\n\n1. Next`, "<ol><li>Step GIST Run <code>x</code></li><li>Next</li></ol>"],
    [`- Step\n\n    ${gist}\n    Run \`x\`\n- Next`, "<ul><li>Step GIST Run <code>x</code></li><li>Next</li></ul>"],
    [`1. ${gist}\n   Run \`x\`\n1. Next`, "<ol><li>GIST Run <code>x</code></li><li>Next</li></ol>"],
    [`1. Step ${gist} Run \`x\`\n1. Next`, "<ol><li>Step GIST Run <code>x</code></li><li>Next</li></ol>"],
    [
      "- Step\n  {{% notice info %}}\n  Run `x`\n  {{% /notice %}}\n- Next",
      '<ul><li>Step <aside class="notice notice-info">Run <code>x</code></aside></li><li>Next</li></ul>'
    ],
    [
      "> {{% notice info %}}\n> Run `x`\n> {{% /notice %}}\n\nAfter",
      '<blockquote><aside class="notice notice-info">Run <code>x</code></aside></blockquote>After'
    ]
  ];

  for (const [source, expected] of cases) {
    const html = renderPage(page(source))
      .replace(/<p class="gist-embed">.*<\/p>/, " GIST ")
      .replace(/<\/?p>|\n/g, " ")
      .replace(/\s+/g, " ")
      .replace(/(^|>) | (?=<\/|<li|$)/g, "$1");

    assert.equal(html, expected, source);
  }
});

test("reads the text around a shortcode the same way as the raw HTML check", () => {
  const script = '<script src="x.js"></script>';
  const live = [
    [`{{% notice info %}}<div>\n~~~html\n${script}\n~~~\n</div>\n{{% /notice %}}`, 3],
    [`<div>\n{{< ref "awk" >}}\n~~~\n${script}\n~~~\n</div>`, 4],
    [`- {{< youtube abc >}}<div>\n  ~~~\n  ${script}\n  ~~~\n  </div>`, 3]
  ];
  const code = [
    [`{{% notice info %}}\nText\n{{% /notice %}}\n    ${script}`],
    // What a shortcode lists, if anything, does not change the text after it.
    [`- Item\n{{% children %}}\n    ${script}`, []],
    [
      `{{% children description="true" %}}\n~~~\n${script}\n~~~`,
      [{ url: "/a/", title: "A", description: "One\n\n~~~", frontmatter: {}, children: [] }]
    ]
  ];

  for (const [body, line] of live) {
    assert.match(renderPage(page(body)), /<script/, body);
    assert.deepEqual(findRawHtmlProblems(body).map((problem) => problem.line), [line], body);
  }
  for (const [body, children] of code) {
    assert.doesNotMatch(renderPage({ ...page(body), children }), /<script/, body);
    assert.deepEqual(findRawHtmlProblems(body), [], body);
  }
});

test("never nests anchors in headings that contain a link", () => {
  const html = renderPage(page("## [Link](https://x.y) title\n\n## Plain"));

  assert.doesNotMatch(html, /<a [^>]*>(?:(?!<\/a>).)*<a /s);
  assert.match(
    html,
    /<h2 id="link-title" tabindex="-1"><a href="https:\/\/x\.y" target="_blank" rel="noopener noreferrer">Link<\/a> title <a class="heading-permalink" href="#link-title" aria-label="Permalink to Link title">#<\/a><\/h2>/
  );
  assert.match(
    html,
    /<h2 id="plain" tabindex="-1"><a class="header-anchor" href="#plain">Plain<\/a><\/h2>/
  );
});

test("labels permalinks of headings that link an image", () => {
  const html = renderPage(page("## [![logo](x.png)](https://e.x) Tool\n\n## [![img](a.png)](b)"));

  assert.match(html, /<h2 id="tool"[^>]*>.*aria-label="Permalink to logo Tool">#<\/a><\/h2>/);
  assert.doesNotMatch(html, /href="#"/);
  assert.doesNotMatch(html, /aria-label="Permalink to "/);
});

test("collects the same heading ids the renderer emits for headings with refs", () => {
  const body = '## Using [awk]({{< ref "awk" >}})\n\n## Pair with {{< ref "awk" >}}';
  const html = renderPage(page(body));
  const rendered = [...html.matchAll(/<h2 id="([^"]*)"/g)].map((match) => match[1]);
  const refIndex = createRefIndex(buildContentIndex({ strict: false }).pages);

  assert.deepEqual(rendered, ["using-awk", "pair-with-commands-unix-awk"]);
  assert.deepEqual([...collectAnchors(body, { page: {}, refIndex })], rendered);
});

test("highlights labelled bash fences with class-based tokens", () => {
  const html = renderPage(page(fence("bash", 'echo "$HOME" # where am I')));

  assert.match(html, /^<pre><code class="language-bash">/);
  assert.match(html, /<span class="hljs-built_in">echo<\/span>/);
  assert.match(html, /<span class="hljs-variable">\$HOME<\/span>/);
  assert.match(html, /<span class="hljs-comment"># where am I<\/span>/);
});

test("resolves fence languages case-insensitively and through aliases", () => {
  const powershell = renderPage(page(fence("PowerShell", "Get-Process | Where-Object { $_.CPU -gt 1 }")));
  const cmd = renderPage(page(fence("cmd", "echo %PATH%\nREM note")));

  assert.match(powershell, /<code class="language-PowerShell">/);
  assert.match(powershell, /<span class="hljs-built_in">Get-Process<\/span>/);
  assert.match(cmd, /<code class="language-cmd">/);
  assert.match(cmd, /<span class="hljs-variable">%PATH%<\/span>/);
  assert.match(cmd, /<span class="hljs-comment">REM note<\/span>/);

  assert.equal(highlightLanguage("POWERSHELL"), "powershell");
  assert.equal(highlightLanguage("Cmd"), "cmd");
  assert.equal(highlightLanguage("HTML"), "html");
});

test("leaves plain, unlabelled and unknown fences exactly as before", () => {
  const plainMarkdown = createMarkdown();
  const code = 'sudo cat /etc/shadow | grep "<root>" && echo $HOME';

  for (const label of ["plain", "", "sudo", "no-such-language"]) {
    const source = fence(label, code);
    const html = renderPage(page(source));

    assert.equal(html, plainMarkdown.render(source), `fence "${label}"`);
    assert.doesNotMatch(html, /<span/, `fence "${label}"`);
  }
  assert.equal(highlightLanguage("plain"), null);
  assert.equal(highlightCode(code, "plain"), "");
});

test("leaves oversized and long-word-run fences plain so the build stays fast", () => {
  const plainMarkdown = createMarkdown();
  const cases = [
    ["shellcode", `echo ${"4142".repeat(50000)}`],
    ["oversized", "echo ok\n".repeat(MAX_HIGHLIGHT_LENGTH / 8 + 1)]
  ];

  for (const [name, code] of cases) {
    const source = fence("bash", code);
    const started = performance.now();
    const html = renderPage(page(source));

    assert.ok(performance.now() - started < 1000, name);
    assert.equal(highlightCode(code, "bash"), "", name);
    assert.equal(html, plainMarkdown.render(source), name);
  }
  assert.match(highlightCode(`echo ${"41".repeat(400)}`, "bash"), /hljs-built_in/);
});

test("escapes markup inside highlighted code", () => {
  const cases = [
    ["bash", 'echo "<script>alert(1)</script>"'],
    ["html", '<img src=x onerror="alert(1)"></code></pre><script>x</script>']
  ];

  for (const [language, code] of cases) {
    const html = renderPage(page(fence(language, code)));
    const inner = html.match(/^<pre><code class="language-\w+">([\s\S]*)<\/code><\/pre>\n$/)?.[1];

    assert.ok(inner, language);
    assert.match(inner, /<span class="hljs-/, language);
    assert.doesNotMatch(inner, /<(?!\/?span[\s>])/, language);
    assert.equal(codeText(inner), `${code}\n`, language);
  }
});

test("emits no inline style attributes for any highlighted language", () => {
  const languages = [
    "bash", "PowerShell", "cmd", "yaml", "html", "c", "cpp",
    "json", "python", "javascript", "ini", "sql", "diff"
  ];
  const code = 'x = "a" # 1 <b style="color:red">';
  const html = renderPage(page(languages.map((language) => fence(language, code)).join("\n\n")));

  assert.equal(html.match(/<pre>/g)?.length, languages.length);
  assert.equal(html.match(/<span class="hljs-/g)?.length > languages.length, true);
  assert.doesNotMatch(html, /<[^>]*\sstyle\s*=/i);
});

test("keeps the text of every labelled fence in the corpus intact", () => {
  const markdown = createMarkdown();
  let highlighted = 0;

  for (const file of walkMarkdownFiles()) {
    const source = readFileSync(path.join(contentRoot, file), "utf8");
    for (const token of markdown.parse(parseFrontmatter(source, file).content, {})) {
      if (token.type !== "fence") continue;
      const html = highlightCode(token.content, token.info.trim().split(/\s+/)[0]);
      if (!html) continue;
      highlighted += 1;
      assert.doesNotMatch(html, /<[^>]*\sstyle\s*=/i, file);
      assert.equal(codeText(html), token.content, `${file}: ${token.info}`);
    }
  }
  assert.ok(highlighted > 0);
});

test("renders table column alignment as classes instead of inline styles", () => {
  const html = renderPage(
    page(["| Left | Center | Right | None |", "| :--- | :---: | ---: | --- |", "| a | b | c | d |"].join("\n"))
  );

  assert.doesNotMatch(html, /<[^>]*\sstyle\s*=/i);
  assert.match(html, /<th class="align-left">Left<\/th>/);
  assert.match(html, /<th class="align-center">Center<\/th>/);
  assert.match(html, /<th class="align-right">Right<\/th>/);
  assert.match(html, /<th>None<\/th>/);
  assert.match(html, /<td class="align-left">a<\/td>/);
  assert.match(html, /<td class="align-center">b<\/td>/);
  assert.match(html, /<td class="align-right">c<\/td>/);
  assert.match(html, /<td>d<\/td>/);
});

test("wraps every table in a labelled container that can be scrolled with the keyboard", () => {
  const table = "| Name | Value |\n| --- | --- |\n| a | b |";
  const html = renderPage(page(`${table}\n\nText\n\n- Item\n\n  ${table.replaceAll("\n", "\n  ")}`));

  assert.equal(
    html.match(/<div class="table-scroll" role="group" aria-label="Table" tabindex="0">\n<table>/g)?.length,
    2
  );
  assert.equal(html.match(/<\/table>\n<\/div>/g)?.length, 2);
  assert.equal(html.match(/<table/g)?.length, 2);
});

test("detects a description with words that the title and the body lack", () => {
  const body = "---\n\nIs a [tool](https://example.com/) to map \"ASN\" ranges & hosts.";
  const addsWords = (description) =>
    descriptionAddsWords({ ...page(body), title: "asnmap", description }, renderPage(page(body)));

  // Bodies often leave out the name that the description starts with.
  assert.equal(addsWords("Asnmap is a tool to map ASN ranges & 'hosts'."), false);
  assert.equal(addsWords(""), false);
  assert.equal(addsWords("Map the ASN ranges"), true);
  // Words have to match in full, and link targets are not text.
  assert.equal(addsWords("ASN range"), true);
  assert.equal(addsWords("example"), true);
});
