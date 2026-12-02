/**
 * Hidden pages (lib/site/hidden.ts, TTR-3340): the packages page is off the site, its old addresses
 * go to a live page in one hop, and links to it lose the link but keep the words.
 *   npm test
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { HIDDEN_PAGES, isHidden, unlinkHidden, withoutHidden, withoutHiddenNav } from "../lib/site/hidden.ts";
import { redirectRows } from "../redirects.ts";
import { sitemapXml } from "../lib/site/sitemaps.ts";

const PACKAGES = "/outdoor-living-packages-connecticut/";
const seed = JSON.parse(readFileSync(new URL("../content/seed.json", import.meta.url), "utf8")) as { _type: string; path?: string }[];
const livePaths = new Set(seed.filter((d) => ["page", "post", "archivePage"].includes(d._type) && d.path && !isHidden(d.path)).map((d) => d.path));

test("the packages page is hidden and its content is still in the built-in copy", () => {
  assert.ok(isHidden(PACKAGES));
  assert.ok(isHidden(`https://alphahardscapes.com${PACKAGES}#breadcrumb`));
  assert.ok(isHidden("/outdoor-living-packages-connecticut"));
  assert.ok(!isHidden("/walkway-patio-connecticut/"));
  assert.ok(seed.some((d) => d._type === "page" && d.path === PACKAGES), "page kept in content/seed.json");
});

test("every replacement page is live and not itself redirected", () => {
  const sources = new Set(redirectRows.filter((r) => !r.query).map((r) => r.source));
  for (const target of Object.values(HIDDEN_PAGES)) {
    assert.ok(livePaths.has(target), target);
    assert.ok(!sources.has(target), `${target} is a redirect source`);
  }
});

test("no redirect points at a hidden page, and each lands on a live page in one hop", () => {
  const sources = new Set(redirectRows.filter((r) => !r.query).map((r) => r.source));
  const old = (JSON.parse(readFileSync(new URL("../content/redirects.json", import.meta.url), "utf8")) as { destination: string }[]).filter((r) => r.destination === PACKAGES);
  assert.ok(old.length >= 19, "content/redirects.json still holds the original rules");
  for (const r of redirectRows) assert.ok(!isHidden(r.destination), `${r.source} -> ${r.destination}`);
  const moved = redirectRows.filter((r) => r.destination === HIDDEN_PAGES[PACKAGES]);
  assert.ok(moved.length >= old.length);
  for (const r of moved) assert.ok(!sources.has(r.destination), `chain from ${r.source}`);
});

test("menu items linking to a hidden page are dropped at any depth", () => {
  const header = {
    tpl: "x",
    content: [{ items: [{ children: [{ _type: "navItem", link: "/fire-features-connecticut/" }, { _type: "navItem", link: PACKAGES }] }] }],
  };
  const out = withoutHiddenNav(header);
  assert.deepEqual(out.content[0].items[0].children, [{ _type: "navItem", link: "/fire-features-connecticut/" }]);
  assert.equal(header.content[0].items[0].children.length, 2, "the original is not changed");
});

test("links to a hidden page keep their words and lose the link; other links stay", () => {
  const html = `<p>See our <a href="${PACKAGES}">outdoor living packages</a> and <a href="/walkway-patio-connecticut/">patios</a>, or <a class="x" href="https://alphahardscapes.com${PACKAGES}">this</a>.</p>`;
  assert.equal(unlinkHidden(html), '<p>See our outdoor living packages and <a href="/walkway-patio-connecticut/">patios</a>, or this.</p>');
});

test("the sitemap leaves hidden pages out", () => {
  const rows = withoutHidden([
    { path: "/", type: "page" },
    { path: PACKAGES, type: "page" },
    { path: "/walkway-patio-connecticut/", type: "page" },
  ]);
  const xml = sitemapXml("page-sitemap.xml", "https://alphahardscapes.com", rows, []);
  assert.ok(!xml.includes(PACKAGES));
  assert.ok(xml.includes("/walkway-patio-connecticut/"));
});
