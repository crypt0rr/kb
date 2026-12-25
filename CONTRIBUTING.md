# Contributing

Pull requests with new pages or corrections are welcome. Give the pull request a title that describes the content.

## Add a page

1. Create a folder with a short lowercase name in the right section, for example `content/tools/other/toolname/`. The folder name becomes the address.
2. Copy the template below to `index.md` in that folder.
3. Put images in `images/` and downloads in `files/`, next to `index.md`. See [Files and addresses](#files-and-addresses) for what a download needs.
4. Run the [checks](#checks).

### Template

````markdown
---
title: "Toolname"
description: "One sentence that says what the tool does."
date: 2026-01-31
weight: 100
tags: ['Active Directory']
---

What the tool does and when you would use it.

## Installation

```bash
sudo apt install toolname
```

## Usage

```bash
toolname -u <user> -p <password> <target>
```

## Examples

![Toolname listing the open ports of one host](images/example.png)

## URL List

- [Github.com - Toolname](https://github.com/owner/toolname)
````

- `title` appears in the menu and the search results. `description` appears under the title, in lists of pages, and in link previews.
- `weight` sets the order within the section; a lower number comes first.
- `tags` lists what the page is about. Reuse [existing tags](https://kb.offsec.nl/tags/) where you can.
- `status` is optional. Use `deprecated` or `archived` for a tool that should not be used anymore, and say what replaces it.
- Leave out `lastReviewed`. A maintainer adds it after checking the page.

## Write

- Use UTF-8 and the same Markdown style as the other pages.
- Write placeholders in commands as `<user>` or `<target>`, inside a code block.
- Use Markdown instead of HTML. Only plain elements such as `<br>` and `<video>` are allowed.
- Give code blocks a language, such as `bash`, `powershell`, or `python`, and use `plain` for output.
- Describe in the alternative text what an image shows, not just "Example".
- Do not include client data, real credentials, or secrets.

These shortcodes are available:

| Shortcode | Result |
| --- | --- |
| `[NetExec]({{< ref "netexec" >}})` | Link to another page by its folder name |
| `{{%resources pattern=".*(zip)"/%}}` | List of matching files in `files/` |
| `{{% notice warning %}}Text{{% /notice %}}` | Highlighted box, `info` or `warning` |
| `{{< youtube VIDEO_ID >}}` | YouTube video |

## Files and addresses

- Every file in `content/` that is not Markdown is published. The limit is 25 MB per file, and 1 MB for an image on a page.
- Every file must be shown, linked, or listed on a page. For downloads in `files/`, use the `resources` shortcode.
- Save screenshots as WebP. The [README](README.md#checks) shows how to use a short clip instead of a large GIF.
- Link to other pages by address, such as `../nmap/`, not to their `.md` file.
- Record every program, script, and archive in `scripts/download-sources.json` with its source, version, licence, and hash. The [README](README.md#checks) explains the fields. Prefer a link to the project's own download page over a copy.
- Offer an HTML file as a zip.
- When you move or rename a page, add its old address to `public/_redirects`, once with and once without the trailing slash.

## Checks

Install the Node.js version from `.node-version`, then run:

```bash
npm ci
npm run check:content
npm run check:links
npm run dev
```

`npm run dev` shows the site on your own machine. `npm run validate` runs everything that has to pass in the pull request, except the browser tests and the Markdown lint. For the lint, install [rumdl](https://github.com/rvben/rumdl) and run:

```bash
rumdl check --config .markdownlint.yml content/ README.md CONTRIBUTING.md
```

The [README](README.md) explains the checks and the build in detail.
