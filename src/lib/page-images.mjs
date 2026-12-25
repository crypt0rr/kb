import path from "node:path";

/**
 * The most image data one page may load, so pages stay usable on a phone or a
 * VPN connection.
 */
export const MAX_PAGE_IMAGE_BYTES = 2 * 1024 * 1024;

const imageFile = /\.(?:avif|gif|jpe?g|png|svg|webp)$/i;

/**
 * The site paths of the images that a generated page loads from its own site,
 * without a leading slash and each one once. An image that the page only links
 * to is not loaded with it, so it is left out.
 *
 * `file` is the path of the page in the site, such as `cve/x/index.html`.
 */
export function pageImages(html, file) {
  const images = new Set();
  for (const [tag] of String(html).matchAll(/<(?:img|source|video)\b(?:"[^"]*"|'[^']*'|[^>"'])*>/gi)) {
    const source = tag.match(/\s(?:src|poster)\s*=\s*"([^"]+)"/i)?.[1];
    if (!source || /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(source)) continue;

    const address = decodeAddress(source.replace(/&amp;/g, "&").replace(/[?#].*$/, ""));
    if (!imageFile.test(address)) continue;
    images.add(path.posix.join("/", address.startsWith("/") ? "" : path.posix.dirname(file), address).slice(1));
  }
  return [...images];
}

function decodeAddress(value) {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}
