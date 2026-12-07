/**
 * Stand-ins for the documents TTR OS writes for a NEW page on this site (TTR-3659), in the exact shapes of
 * ttr-portal's lib/connectors/sanity.ts (pieceToDoc, markdownToPortableText, nodesPage) and the node template
 * of its migration 0596. The words are from the engine's real Avon draft (/hardscaping-avon-ct/, Nov 14).
 */

const keyer = () => {
  let n = 0;
  return () => `k${(n++).toString(36).padStart(4, "0")}`;
};

type Span = { _type: "span"; _key: string; text: string; marks: string[] };
type Def = { _type: "link"; _key: string; href: string };
export type Pt = { _type: "block"; _key: string; style: string; markDefs: Def[]; children: Span[]; listItem?: string; level?: number };

/** **bold** and [text](url), like the engine's spans(); links to the site become relative. */
function spans(text: string, key: () => string, defs: Def[]): Span[] {
  const out: Span[] = [];
  const re = /\*\*([^*]+)\*\*|\[([^\]]+)\]\(([^)\s]+)\)/g;
  let last = 0;
  for (const m of text.matchAll(re)) {
    if (m.index! > last) out.push({ _type: "span", _key: key(), text: text.slice(last, m.index), marks: [] });
    if (m[1]) out.push({ _type: "span", _key: key(), text: m[1], marks: ["strong"] });
    else {
      const d: Def = { _type: "link", _key: key(), href: m[3].replace(/^https:\/\/alphahardscapes\.com/, "") || "/" };
      defs.push(d);
      out.push({ _type: "span", _key: key(), text: m[2], marks: [d._key] });
    }
    last = m.index! + m[0].length;
  }
  if (last < text.length) out.push({ _type: "span", _key: key(), text: text.slice(last), marks: [] });
  return out;
}

/** The engine's markdownToPortableText: H2 to H4, bullet and numbered items, paragraphs. */
export function markdownToPt(md: string): Pt[] {
  const key = keyer();
  const out: Pt[] = [];
  let para: string[] = [];
  const block = (style: string, text: string, list?: string): Pt => {
    const markDefs: Def[] = [];
    return { _type: "block", _key: key(), style, markDefs, children: spans(text, key, markDefs), ...(list ? { listItem: list, level: 1 } : {}) };
  };
  const flush = () => {
    if (para.length) out.push(block("normal", para.join(" ")));
    para = [];
  };
  for (const raw of md.split("\n")) {
    const line = raw.trim();
    const h = /^(#{1,4})\s+(.*)$/.exec(line), ul = /^[-*]\s+(.*)$/.exec(line), ol = /^\d+[.)]\s+(.*)$/.exec(line);
    if (!line) flush();
    else if (h) { flush(); out.push(block(`h${Math.min(Math.max(h[1].length, 2), 4)}`, h[2])); }
    else if (ul || ol) { flush(); out.push(block("normal", (ul || ol)![1], ul ? "bullet" : "number")); }
    else para.push(line);
  }
  flush();
  return out;
}

/** ttr-portal migration 0596: Alpha's new page template (copied from the /avon/ page). */
const TPL = {
  shell: "3022214baa",
  frameTpl: '<div id="content" class="site-content"><div class="ast-container"><div data-elementor-type="wp-page" data-elementor-id="4406" class="elementor elementor-4406" data-elementor-post-type="page">[[@nodes:content]]</div></div> <!-- ast-container --></div>',
  banner: '<div class="elementor-element elementor-element-75b45cef e-con-full banner-wrapper e-flex e-con e-parent" data-id="75b45cef" data-element_type="container" data-e-type="container" data-settings="{&quot;background_background&quot;:&quot;classic&quot;}"><div class="elementor-element elementor-element-4d87cfb2 e-flex e-con-boxed e-con e-child" data-id="4d87cfb2" data-element_type="container" data-e-type="container" data-settings="{&quot;background_background&quot;:&quot;classic&quot;}"><div class="e-con-inner">[[@nodes:children]]</div></div></div>',
  body: '<div class="elementor-element elementor-element-520c162e e-flex e-con-boxed e-con e-parent" data-id="520c162e" data-element_type="container" data-e-type="container"><div class="e-con-inner">[[@nodes:children]]</div></div>',
  heading: '<div class="elementor-element elementor-element-7ce9c5dc elementor-widget elementor-widget-heading" data-id="7ce9c5dc" data-element_type="widget" data-e-type="widget" data-widget_type="heading.default"><div class="elementor-widget-container"><h1 class="elementor-heading-title elementor-size-default">[[@text:title]]</h1></div></div>',
  text: '<div class="elementor-element elementor-element-0f88e8e elementor-widget elementor-widget-text-editor" data-id="0f88e8e" data-element_type="widget" data-e-type="widget" data-widget_type="text-editor.default"><div class="elementor-widget-container">[[@rich:body]]</div></div>',
};

/** The engine's nodesPage: a banner container with the H1, a body container with heading and text widgets. */
export function nodesPage(title: string, md: string) {
  const blocks = markdownToPt(md);
  let n = 0;
  const node = (type: string, extra: Record<string, unknown>, tpl: string) => ({ _key: `n${n}`, _type: type, elId: `e${n++}`, ...extra, tpl });
  const heading = (text: string, level: number) => node("elHeading", { title: text, widget: "heading" }, level === 1 ? TPL.heading : TPL.heading.replace(/<h1/gi, `<h${level}`).replace(/<\/h1>/gi, `</h${level}>`));
  const kids: Record<string, unknown>[] = [];
  let run: Pt[] = [];
  const flush = () => {
    if (run.length) kids.push(node("elText", { body: run, widget: "text-editor" }, TPL.text));
    run = [];
  };
  for (const b of blocks) {
    if (/^h[2-4]$/.test(b.style)) { flush(); kids.push(heading(b.children.map((c) => c.text).join(""), b.style === "h2" ? 2 : 3)); }
    else run.push(b);
  }
  flush();
  return { shell: TPL.shell, frameTpl: TPL.frameTpl, content: [node("elContainer", { children: [heading(title, 1)] }, TPL.banner), node("elContainer", { children: kids }, TPL.body)] };
}

export const AVON_TITLE = "Hardscaping in Avon, CT: Patios, Walls & Outdoor Living";
export const AVON_PATH = "/hardscaping-avon-ct/";

export const AVON_MD = `Alpha Hardscapes builds paver and natural stone patios, walkways, retaining walls, outdoor kitchens, fire pits and stone steps for homeowners in Avon, CT. Alpha Hardscapes is owned by Sebastian Ullrich and mainly builds patios and outdoor living. Call (475) 227-6896 to request a project quote.

Written by Sebastian Ullrich, owner of Alpha Hardscapes

## What is hardscaping?

Hardscaping is the stone and masonry side of a yard: patios, walkways, walls and steps. You can read more on our page about [paver patios and walkways](https://alphahardscapes.com/walkway-patio-connecticut/).

## What hardscaping does Alpha Hardscapes build in Avon?

We mainly build patios and outdoor living.

In Avon, that includes:

- Paver patios and natural stone patios
- Walkways and stone steps
- Retaining walls
- Outdoor kitchens
- Fire pits and fire features
- Masonry, masonry repair, thinstone and chimneys
- Pools and outdoor living packages

If you are still at the ideas stage, see our guide to [planning a hardscaped outdoor space](https://alphahardscapes.com/blog/hardscaping-pavers-planning-your-outdoor-space/).

## Do you serve Avon and nearby towns?

Yes. We serve homeowners in Avon, Cheshire, Southington, Farmington, Berlin, Glastonbury and West Hartford, CT.

You can also see [our work in West Hartford, CT](https://alphahardscapes.com/uncategorized/west-hartford/).

## Do I need a permit for a retaining wall in Avon, CT?

A retaining wall in Avon may need a permit. Under the Connecticut State Building Code (R105.2), only retaining walls up to 3 feet tall with no extra load behind them are exempt. That height is measured from finished grade at the bottom of the wall to finished grade at the top. For a plain-language summary of the rule, see the [PermitDeck Connecticut permit guide](https://permitdeck.com/guides/what-you-can-build-without-a-permit/connecticut).

The exemption only applies when there is no extra load behind the wall. In plain words, "extra load" means added weight pressing on the soil the wall holds back, beyond the ground itself. A slope rising up behind the wall, a driveway or parking area, or a shed or other structure near the top of the wall all push harder on it. A wall with that kind of weight behind it needs a permit even if it is under 3 feet.

Permits in Connecticut are handled town by town. Confirm the current rules with Avon's building department before any wall goes in, and talk them through with your contractor.

Choosing the wall material is the other big decision. Our article on [natural stone vs wall block retaining walls](https://alphahardscapes.com/blog/natural-stone-vs-wall-block/) compares the two.

## What can you build without a permit in Connecticut?

It depends on the project and the town. For retaining walls, the state rule is explained in full in the permit answer above.

- **Retaining walls up to 3 feet:** Do not need a permit when measured from finished grade at the bottom to finished grade at the top and with no extra load (such as a slope, driveway or structure) behind them
- **Taller retaining walls or walls holding back extra load:** Generally do need a permit
- **Patios, walkways, fire features, outdoor kitchens and pools:** Permit rules are set by your town. Check with Avon's building department, and ask us about it when you call.

## How do I get a project quote?

Call (475) 227-6896, or request a project quote on our website. We quote single patios, retaining walls and full outdoor living spaces in Avon.

## Ready to plan your Avon patio or outdoor living space?

See our [outdoor living packages](https://alphahardscapes.com/outdoor-living-packages-connecticut/) if you want more than a single patio.

## Frequently asked questions

### What is the retaining wall permit limit in Connecticut?

3 feet. Under the Connecticut State Building Code's permit-exemption section (R105.2), walls up to 3 feet do not need a permit. That height is measured from finished grade at the bottom of the wall to finished grade at the top.

Taller walls generally do need a permit.

### Do I need a permit for a patio in Avon?

It depends on the project. Patio permit rules are set by the town. Check with Avon's building department, and ask us about it when you call.

### What does a paver patio cost in Avon?

Alpha Hardscapes does not publish set prices. Each project is quoted on its own. Call (475) 227-6896 to request yours.

### Do you build natural stone patios as well as pavers?

Yes. We build both paver patios and natural stone patios, plus walkways and stone steps.

### Do you build outdoor kitchens and fire pits in Avon?

Yes. Outdoor kitchens, fire pits and fire features are part of the outdoor living work we build for Avon homeowners.

Planning a new patio, a retaining wall or a backyard with an outdoor kitchen and fire pit in Avon? [Request your free project quote](https://alphahardscapes.com/) or call (475) 227-6896.
`;

/** The engine's JSON-LD (answers.ts jsonLd): business, article with the author, and FAQPage. */
export const AVON_SCHEMA = JSON.stringify({
  "@context": "https://schema.org",
  "@graph": [
    { "@type": "LocalBusiness", "@id": "https://alphahardscapes.com/#business", name: "Alpha hardscapes", url: "https://alphahardscapes.com/" },
    {
      "@type": "Article",
      "@id": `https://alphahardscapes.com${AVON_PATH}#article`,
      headline: AVON_TITLE,
      url: `https://alphahardscapes.com${AVON_PATH}`,
      author: { "@type": "Person", name: "Sebastian Ullrich", url: "https://alphahardscapes.com/author/sebastian/" },
    },
    { "@type": "FAQPage", "@id": `https://alphahardscapes.com${AVON_PATH}#faq`, mainEntity: [{ "@type": "Question", name: "What is the retaining wall permit limit in Connecticut?", acceptedAnswer: { "@type": "Answer", text: "3 feet." } }] },
  ],
});

const seo = (schema: string) => ({
  title: "Hardscaping in Avon, CT: Patios, Walls & Outdoor Living",
  description: "Hardscaping in Avon, CT from Alpha Hardscapes: paver and natural stone patios, walkways, retaining walls, outdoor kitchens and fire features. Free project quotes.",
  canonical: `https://alphahardscapes.com${AVON_PATH}`,
  publishedTime: "2026-11-14T04:10:50.219Z",
  modifiedTime: "2026-11-14T04:10:50.219Z",
  schema,
});

/** Today's shape (newPageOn off): a plain Portable Text body. A draft, as the review link reads it. */
export const avonBody = () => ({
  _id: "drafts.ttr-seo-29e9247f-88cd-4fd8-b315-5be8dc3f55e6",
  _type: "page",
  title: AVON_TITLE,
  path: AVON_PATH,
  slug: { _type: "slug", current: "hardscaping-avon-ct" },
  body: markdownToPt(AVON_MD),
  seo: seo(AVON_SCHEMA),
});

/** The node template shape (newPageOn on). */
export const avonNodes = () => ({
  _id: "ttr-seo-29e9247f-88cd-4fd8-b315-5be8dc3f55e6",
  _type: "page",
  title: AVON_TITLE,
  path: AVON_PATH,
  slug: { _type: "slug", current: "hardscaping-avon-ct" },
  ...nodesPage(AVON_TITLE, AVON_MD),
  seo: seo(AVON_SCHEMA),
});

/** A short page with no byline, no FAQPage in its data and no closing section; with the engine's photos. */
export const STEPS_MD = `Stone steps join a front walk, a patio or a slope in one safe line.

## What stone works for steps?

Granite and natural stone treads are common choices.

1. Measure the rise of the slope.
2. Pick the tread stone.
3. Set the base.

## Frequently asked questions

### How long do stone steps last?

Stone steps built on a proper base last for many years.

### Can steps have lights?

Yes. Step lights can be built into the risers.
`;

export const stepsBody = () => ({
  _id: "drafts.ttr-seo-11111111-2222-3333-4444-555555555555",
  _type: "page",
  title: "Stone Steps in Cheshire, CT",
  path: "/stone-steps-cheshire-ct/",
  body: [
    ...markdownToPt(STEPS_MD).slice(0, 2),
    { _type: "image", _key: "ttrimg0", asset: { _type: "reference", _ref: "image-0123456789abcdef0123456789abcdef01234567-1200x900-jpg" }, alt: "Granite steps at a front entry" },
    ...markdownToPt(STEPS_MD).slice(2),
  ],
  mainImage: { _type: "image", asset: { _type: "reference", _ref: "image-89abcdef0123456789abcdef0123456789abcdef-1600x1200-jpg" }, alt: "New stone steps beside a patio" },
  seo: { title: "Stone Steps in Cheshire, CT", canonical: "https://alphahardscapes.com/stone-steps-cheshire-ct/", schema: JSON.stringify({ "@context": "https://schema.org", "@type": "Article", headline: "Stone Steps in Cheshire, CT" }) },
});
