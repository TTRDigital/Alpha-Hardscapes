/**
 * The content page template for NEW pages TTR OS writes (lib/site/ttr-page.ts, TTR-3659): both shapes the
 * engine writes render in the site's service page components, and no existing page ever takes the template.
 *   npm test
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { buildSiteData, type SeedDoc } from "../lib/site/local.ts";
import { renderDocument, type PageDoc } from "../lib/site/render.ts";
import { isTtrPage, layout, reviewsFor, pageBlocks, relatedServices, withFaqData } from "../lib/site/ttr-page.ts";
import { AVON_PATH, AVON_TITLE, avonBody, avonNodes, stepsBody } from "./fixtures/ttr-os.ts";

const seed = JSON.parse(readFileSync(new URL("../content/seed.json", import.meta.url), "utf8")) as SeedDoc[];
const data = buildSiteData(seed);
const opts = { projectId: "7ysj6im9", dataset: "production", origin: "https://alphahardscapes.com" };
const render = (doc: Record<string, unknown>) => renderDocument({ kind: "page", doc: doc as PageDoc, ancestors: [] }, data, String(doc.path), opts);
const count = (html: string, re: RegExp) => (html.match(re) || []).length;
const plain = (html: string) => html.replace(/<\/?(a|b|strong|em|span)\b[^>]*>/g, "").replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\s+/g, " ");

test("only TTR OS new pages take the template; no page, post or listing on the site does", () => {
  assert.ok(isTtrPage({ _id: "ttr-seo-abc" }));
  assert.ok(isTtrPage({ _id: "drafts.ttr-seo-abc" }));
  assert.ok(isTtrPage({ _id: "x", _type: "page", body: [{ _type: "block", children: [] }] }), "a body and no Elementor content");
  assert.ok(!isTtrPage({ _id: "post-1", _type: "post", body: [{ _type: "block", children: [] }] }), "posts keep the blog design");
  assert.ok(!isTtrPage({ _id: "page-1", content: [{ _type: "elContainer" }], body: [{ _type: "block" }] }));
  assert.ok(!isTtrPage({ _id: "page-1" }));
  for (const d of seed) assert.ok(!isTtrPage(d), `${d._id} ${String(d.path || "")}`);
});

test("existing pages keep their HTML and never carry the design mark", () => {
  for (const d of seed.filter((x) => x._type === "page").slice(0, 60)) {
    const html = renderDocument({ kind: "page", doc: d as unknown as PageDoc, ancestors: (d.ancestorPaths as string[]) || [] }, data, String(d.path), opts);
    assert.ok(!html.includes("data-ttr-design"), String(d.path));
    assert.ok(!html.includes('id="ttr-page"'), String(d.path));
  }
});

for (const [shape, make] of [["plain body", avonBody], ["node template", avonNodes]] as const) {
  test(`a new page (${shape}) gets the v2 content page design, direction B (TTR-3659)`, () => {
    const html = render(make());
    // The fire features page's frame and shell, and the design mark on <body>.
    assert.match(html, /<body data-ttr-design="alpha-v2" class="[^"]*elementor-page-4409/);
    assert.match(html, /\/assets\/css\/post-4409\.css/);
    // Banner: one H1, a real project photo, Sebastian's byline with his photo, the quote button and the phone.
    assert.equal(count(html, /<h1\b/g), 1);
    assert.match(html, /<h1>Hardscaping in Avon, CT: Patios, Walls &amp; Outdoor Living<\/h1>/);
    assert.match(html, /<figure class="t3-proof"><img [^>]*before-after-\d-e\d+\.png/);
    assert.match(html, /class="t2-byline">.*Written by <a href="\/author\/sebastian\/" rel="author">Sebastian Ullrich<\/a>, owner of Alpha Hardscapes/);
    assert.match(html, /sebastian-ullrich-alpha-hardscapes\.jpg/);
    assert.match(html, /Get Your Free Estimate/);
    assert.match(html, /href="tel:4752276896"/);
    // Sections as H2s with anchors and the guide menu; a real before and after; real Google reviews.
    for (const h of ["What is hardscaping?", "How do I get a project quote?"]) assert.ok(html.includes(`>${h}</h2>`), h);
    assert.match(html, /class="t3-row t3-pair/);
    assert.match(html, /class="t3-featured"/);
    assert.equal(count(html, /class="t2-review /g), 2);
    assert.match(html, /class="t3-gallery"/);
    assert.match(html, /Where we work/);
    // FAQ: the site's accordion, first answer open, one FAQPage in the data (the engine's).
    assert.equal(count(html, /<details id="e-n-accordion-item-ttr\d"/g), 5);
    assert.equal(count(html, /<details[^>]*open=""/g), 1);
    assert.equal(count(html, /"FAQPage"/g), 1);
    // Related services with photos, never a pool; the author box; the closing band with the writer's words.
    assert.match(html, /Other Services We Offer/);
    assert.match(html, /<a class="t2-svc" href="\/walkway-patio-connecticut\/">/);
    assert.ok(!/IMG_8957|class="t2-svc" href="\/pool/.test(html), "no pool photo or pool card");
    assert.match(html, /About the author/);
    assert.match(html, /Ready to plan your Avon patio or outdoor living space\?<\/h2>/);
    assert.match(html, /elementor-4156/);
  });
}

test("both shapes give the same page", () => {
  const a = render(avonBody()).replace(/ttr-seo-[\w-]+/g, "");
  const b = render(avonNodes()).replace(/ttr-seo-[\w-]+/g, "");
  assert.equal(a, b);
});

test("every word the writer sent is on the page, in order", () => {
  const html = plain(render(avonBody()));
  const doc = avonBody();
  let at = 0;
  const sentences = pageBlocks(doc)
    .flatMap((b) => (b._type === "block" ? [(b.children || []).map((c) => c.text).join("")] : []))
    .filter((t) => !/^(Ready to plan|See our outdoor living|Planning a new patio)/.test(t)); // the closing words move to the band at the end
  for (const s of sentences) {
    const i = html.indexOf(s.replace(/\s+/g, " ").trim(), at);
    assert.ok(i >= 0, `missing or out of order: ${s}`);
    at = i;
  }
  assert.ok(html.indexOf("Ready to plan your Avon patio") > at, "closing band after the FAQ");
});

test("a page with no byline, no FAQ data and no closing section", () => {
  const html = render(stepsBody());
  // The engine's main photo is the banner; its body photo stays where the writer put it.
  assert.match(html, /<figure class="t3-proof"><img fetchpriority="high" [^>]*89abcdef0123456789abcdef0123456789abcdef-1600x1200\.jpg/);
  assert.match(html, /<figure class="ttr-figure"><img [^>]*0123456789abcdef0123456789abcdef01234567-1200x900\.jpg/);
  assert.match(html, /<ol><li>Measure the rise of the slope\.<\/li>/);
  // FAQPage added from the accordion, the engine's Article kept.
  const ld = JSON.parse(/<script type="application\/ld\+json" class="yoast-schema-graph">([\s\S]*?)<\/script>/.exec(html)![1]);
  const types = ld["@graph"].map((n: { "@type": string }) => n["@type"]);
  assert.ok(types.includes("Article") && types.includes("FAQPage"), types.join());
  // The band: the site's own heading and the home page's closing words.
  assert.match(html, /Get Your Free <span style="color:#AECD38">Hardscaping &amp; Masonry<\/span> Quote/);
  assert.match(html, /<a class="t2-svc" href="\/walkway-patio-connecticut\/">/);
});

test("reviews on the page's subject come first, word for word", () => {
  assert.equal(reviewsFor("stone steps cheshire", 1)[0].name, "Susan Cianci");
  assert.equal(reviewsFor("retaining walls", 1)[0].name, "Keith");
  assert.equal(reviewsFor("anything", 3).length, 3);
});

test("layout pieces", () => {
  const L = layout(pageBlocks(avonBody()));
  assert.equal(L.sections.length, 6);
  assert.equal(L.faq?.items.length, 5);
  assert.equal(L.closing?.title, "Ready to plan your Avon patio or outdoor living space?");
  assert.equal(L.closing?.body.length, 2);
  assert.deepEqual(relatedServices("stone steps and a walkway", "/stone-steps-connecticut/").map((s) => s.path)[0], "/walkway-patio-connecticut/");
  assert.equal(withFaqData('{"@graph":[{"@type":"FAQPage"}]}', "u", [{ q: "a?", a: [] }]), '{"@graph":[{"@type":"FAQPage"}]}');
  assert.equal(withFaqData(undefined, "u", []), undefined);
  assert.equal(AVON_TITLE.length > 0 && AVON_PATH, "/hardscaping-avon-ct/");
});
