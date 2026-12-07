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
import { isTtrPage, layout, pageBlocks, relatedServices, withFaqData } from "../lib/site/ttr-page.ts";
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
  test(`a new page (${shape}) is laid out in the fire features page's components`, () => {
    const html = render(make());
    // The page frame, shell and body mark.
    assert.match(html, /<body data-ttr-design="alpha-v1" class="[^"]*elementor-page-4409/);
    assert.match(html, /class="elementor elementor-4409"/);
    assert.match(html, /\/assets\/css\/post-4409\.css/);
    // Banner: one H1 with the title, opening text, byline linked to the author page, quote button and phone.
    assert.equal(count(html, /<h1\b/g), 1);
    assert.match(html, /<h1 class="elementor-heading-title elementor-size-default">Hardscaping in Avon, CT: Patios, Walls &amp; Outdoor Living<\/h1>/);
    assert.match(html, /banner-wrapper/);
    assert.match(html, /<p class="ttr-byline">Written by <a href="\/author\/sebastian\/" rel="author">Sebastian Ullrich<\/a>, owner of Alpha Hardscapes<\/p>/);
    assert.match(html, /Get Your Free Estimate/);
    assert.match(html, /href="tel:4752276896"/);
    // Sections: green H2s, the first beside a real project photo, bullets as the site's check list.
    for (const h of ["What is hardscaping?", "What hardscaping does Alpha Hardscapes build in Avon?", "Do I need a permit for a retaining wall in Avon, CT?", "How do I get a project quote?"]) {
      assert.match(html, new RegExp(`elementor-element-2f6c341[^>]*>.{0,80}<h2 class="elementor-heading-title elementor-size-default">${h.replace(/[?.,]/g, "\\$&")}</h2>`));
    }
    assert.match(html, /elementor-element-520c162e[^"]*ttr-photo-sec/);
    assert.match(html, /\/wp-content\/uploads\/2025\/06\/patio-8\.webp/);
    assert.ok(count(html, /class="elementor-icon-list-item"/g) >= 10 + 4, "7 + 3 bullets and 4 related services");
    assert.match(html, /<b>Retaining walls up to 3 feet:<\/b>|<strong>Retaining walls up to 3 feet:<\/strong>/);
    // FAQ: the accordion, first answer open, one FAQPage in the data (the engine's).
    assert.equal(count(html, /<details id="e-n-accordion-item-ttr\d"/g), 5);
    assert.equal(count(html, /<details[^>]*open=""/g), 1);
    assert.match(html, />\s*Frequently asked questions<\/h2>/);
    assert.equal(count(html, /"FAQPage"/g), 1);
    // Related services: the site's own pages, never this one; hidden pages lose their link (unlinkHidden runs in the route).
    assert.match(html, /Other Services We Offer/);
    assert.match(html, /<a href="\/walkway-patio-connecticut\/">Patios and Walkways<\/a>/);
    assert.match(html, /<a href="\/retaining-walls-connecticut\/">Retaining Walls<\/a>/);
    // Closing band: the writer's closing heading and words, Sebastian's photo, the button and the phone.
    assert.match(html, /elementor-element-74ea682f/);
    assert.match(html, /<h2 class="elementor-heading-title elementor-size-default">Ready to plan your Avon patio or outdoor living space\?<\/h2>/);
    assert.match(html, /Planning a new patio, a retaining wall or a backyard with an outdoor kitchen and fire pit in Avon\?/);
    assert.match(html, /\/wp-content\/uploads\/2025\/02\/alpha\.png/);
    // The quote popup the buttons open is on the page.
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
  // No person named by the writer or the data: the business name, never an invented person.
  assert.match(html, /<p class="ttr-byline">By Alpha Hardscapes<\/p>/);
  // The engine's main photo goes beside the first section, its body photo stays where the writer put it.
  assert.match(html, /cdn\.sanity\.io\/images\/7ysj6im9\/production\/89abcdef0123456789abcdef0123456789abcdef-1600x1200\.jpg/);
  assert.match(html, /<figure class="ttr-figure"><img [^>]*0123456789abcdef0123456789abcdef01234567-1200x900\.jpg/);
  assert.match(html, /<ol><li>Measure the rise of the slope\.<\/li>/);
  // FAQPage added from the accordion, the engine's Article kept.
  const ld = JSON.parse(/<script type="application\/ld\+json" class="yoast-schema-graph">([\s\S]*?)<\/script>/.exec(html)![1]);
  const types = ld["@graph"].map((n: { "@type": string }) => n["@type"]);
  assert.ok(types.includes("Article") && types.includes("FAQPage"), types.join());
  const faq = ld["@graph"].find((n: { "@type": string }) => n["@type"] === "FAQPage");
  assert.equal(faq.mainEntity.length, 2);
  assert.equal(faq.mainEntity[1].acceptedAnswer.text, "Yes. Step lights can be built into the risers.");
  // The band: the site's own heading and the home page's closing words.
  assert.match(html, /Get Your Free <span style="color:#AECD38">Hardscaping &amp; Masonry<\/span> Quote/);
  assert.match(html, /Ready to improve your patio, walkway, retaining wall, landscape, or outdoor living space\?/);
  // Related services lead with stone steps' neighbours, never the page itself.
  assert.match(html, /<a href="\/stone-steps-connecticut\/">Stone Steps<\/a>/);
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
