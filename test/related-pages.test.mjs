import assert from "node:assert/strict";
import test from "node:test";
import { getGeneralTags, getPageConnections, getPages, tagSlug } from "../src/lib/content.ts";

const slugs = (page) => new Set(page.tags.map(tagSlug));

const relatedCards = getPages().flatMap((page) =>
  getPageConnections(page)
    .filter(({ kind }) => kind === "related")
    .map((card) => ({
      ...card,
      name: `${page.url} -> ${card.page.url}`,
      from: page,
      shared: [...slugs(card.page)].filter((tag) => slugs(page).has(tag))
    }))
);

test("the label of a related page matches the tags the two pages share", () => {
  assert.ok(relatedCards.length > 0);

  for (const { name, reason, shared } of relatedCards) {
    assert.equal(reason, shared.length > 0 ? "Shared tags" : "Same section", `${name} shares ${shared.join(", ") || "no tag"}`);
  }
});

test("a tag that only names a large section does not relate two pages", () => {
  const general = getGeneralTags();
  assert.ok(general.has("other"));
  assert.ok(general.has("windows"));
  assert.ok(!general.has("ldap"));
  assert.ok(!general.has("active-directory"));

  for (const { name, shared } of relatedCards.filter(({ shared }) => shared.length > 0)) {
    assert.ok(shared.some((tag) => !general.has(tag)), `${name} only shares ${shared.join(", ")}`);
  }
});

test("pages without a shared tag are only offered from the same small section", () => {
  for (const { name, from, page } of relatedCards.filter(({ shared }) => shared.length === 0)) {
    assert.equal(page.parentUrl, from.parentUrl, name);
  }
});
