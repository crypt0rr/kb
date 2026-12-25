import MarkdownIt from "markdown-it";

const markdown = new MarkdownIt({ html: true });
const imageExtension = /\.(?:avif|gif|jpe?g|png|svg|webp)$/i;
const placeholder =
  /^(?:(?:an? )?(?:banner|capture|example|figure|image|img|logo|photo|picture|preview|sample|screen ?shot)s?)?[\s\d._#:-]*$/i;

/**
 * True for alternative text that says nothing about the image: empty, a file
 * name, or only a generic word with an optional number, such as `Example 2`.
 */
export function isPlaceholderAlt(alt) {
  const text = String(alt ?? "").trim();
  return placeholder.test(text) || imageExtension.test(text);
}

/** Counts the images in a page body whose alternative text is a placeholder. */
export function countPlaceholderAlts(body) {
  const source = String(body ?? "");
  if (!source.includes("![")) return 0;

  let count = 0;
  for (const block of markdown.parse(source, {})) {
    for (const token of block.children ?? []) {
      if (token.type === "image" && isPlaceholderAlt(token.content)) count += 1;
    }
  }
  return count;
}
