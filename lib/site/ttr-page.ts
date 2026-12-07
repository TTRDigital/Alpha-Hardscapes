import parts from "../generated/ttr-page.json" with { type: "json" };
import { escapeAttr, escapeHtml } from "../render/html.ts";
import { renderPortableText, type PtBlock, type PtTextBlock } from "../render/portableText.ts";
import { renderImage, renderTpl, type ElImage, type Fields, type RenderContext } from "../render/template.ts";
import type { AuthorInfo, PageDoc, SiteData } from "./render.ts";

/**
 * The content page template for NEW pages written by TTR OS (TTR-3659; Kia, Dec 7: "Every content page that
 * comes to me needs a good design").
 *
 * TTR OS writes a new page into Sanity as a `page` document whose id starts with `ttr-seo-` (a draft:
 * `drafts.ttr-seo-...`), in one of two shapes (ttr-portal lib/connectors/sanity.ts, pieceToDoc):
 *   - a plain Portable Text `body` (H2 to H4 headings, paragraphs, bullet and numbered lists, links, and
 *     the engine's photos as `image` blocks), with no frame, shell or Elementor content. Printed as stored,
 *     that page is blank between the header and the footer;
 *   - the node template (migration 0596, used when the map's `newPageOn` is on): a banner container with
 *     the H1, then a body container holding a flat run of heading widgets and text widgets.
 * Structured data is in `seo.schema` (JSON-LD) either way; the engine's main photo, when it has one, is in
 * `mainImage`.
 *
 * Both shapes are laid out here in the components of the site's own service page /fire-features-connecticut/
 * (copied into lib/generated/ttr-page.json by scripts/ttr-page-parts.ts), top to bottom:
 *   1. the dark banner: H1, the opening text, the byline, "Get Your Free Estimate" and the phone number;
 *   2. the first H2 section beside a real project photo, in the "Why Choose" block (green heading, check list,
 *      quote button and phone), the other H2 sections in a calm reading column with the same heading style,
 *      one of them beside a second photo when the page is long enough;
 *   3. the FAQ (an H2 of H3 questions) as the site's accordion, with FAQPage data when the page has none;
 *   4. "Other Services We Offer": links to the site's own service pages on the same topic;
 *   5. the closing quote band with Sebastian's photo, the writer's closing words, the button and the phone.
 * Header, footer and popups are the site's, as on every page.
 *
 * Every word is the writer's, unchanged and in order, or already on the site (button label, phone number,
 * "Other Services We Offer", the service names from the menu, and the home page's closing line and band
 * heading when the writer sent no closing section). Existing pages never come here (isTtrPage) and keep
 * their exact HTML.
 */

type Part = Fields & { tpl: string };
const P = parts as unknown as {
  shell: string;
  frameTpl: string;
  bodyClass: string;
  popups: number[];
  nodes: Record<string, Part>;
  listItem: string;
  accordionItem: { open: string; closed: string; text: string };
  photos: (ElImage & { topics: string[] })[];
};
const N = P.nodes;

/* ---------------- which pages ---------------- */

/** Put on <body> of every page this template renders, and on no other page (TTR-3659; the TTR OS design gate reads it). */
export const TTR_DESIGN_ATTR = 'data-ttr-design="alpha-v2"';

/** True for a new page TTR OS wrote: its id starts with ttr-seo- (or drafts.ttr-seo-), or it has a body and no Elementor content. */
export function isTtrPage(doc: { _id?: unknown; _type?: unknown; content?: unknown; body?: unknown } | null | undefined): boolean {
  if (!doc || (doc._type !== undefined && doc._type !== "page")) return false;
  if (/^(drafts\.)?ttr-seo-/.test(String(doc._id || ""))) return true;
  const hasTree = Array.isArray(doc.content) && doc.content.length > 0;
  return !hasTree && Array.isArray(doc.body) && doc.body.length > 0;
}

/* ---------------- the writer's text as one list of blocks ---------------- */

type ImgBlock = { _type: "image"; _key?: string; asset?: { _ref?: string }; alt?: string };
export type Block = PtBlock | ImgBlock;

const span = (text: string) => ({ _type: "span" as const, text });
const headingBlock = (level: number, text: string): PtTextBlock => ({ _type: "block", style: `h${level}`, markDefs: [], children: [span(text)] });

/** The page's text in order: the Portable Text body, or the headings and text widgets of the node template (H1 left out). */
export function pageBlocks(doc: { content?: unknown; body?: unknown }): Block[] {
  const out: Block[] = [];
  const walk = (n: Fields) => {
    if (!n || typeof n !== "object") return;
    const tpl = String(n.tpl || "");
    if (n._type === "elHeading" || /elementor-widget-heading/.test(tpl)) {
      const level = Number(/<h([1-6])\b/i.exec(tpl)?.[1] || 2);
      const text = String(n.title ?? "").trim();
      if (level > 1 && text) out.push(headingBlock(Math.min(level, 4), text));
      return;
    }
    if (Array.isArray(n.body)) {
      out.push(...(n.body as Block[]));
      return;
    }
    const field = /\[\[@nodes:(\w+)\]\]/.exec(tpl)?.[1] || "children";
    const kids = n[field];
    if (Array.isArray(kids)) (kids as Fields[]).forEach(walk);
  };
  if (Array.isArray(doc.content) && doc.content.length) (doc.content as Fields[]).forEach(walk);
  if (!out.length && Array.isArray(doc.body)) out.push(...(doc.body as Block[]));
  return out.filter((b) => b && typeof b === "object");
}

const isText = (b: Block): b is PtTextBlock => b._type === "block";
const textOf = (b: Block) => (isText(b) ? (b.children || []).map((c) => c.text || "").join("").trim() : "");
const levelOf = (b: Block) => (isText(b) && !b.listItem && /^h[1-6]$/.test(b.style || "") ? Number(b.style!.slice(1)) : 0);
const plain = (list: Block[]) => list.map(textOf).filter(Boolean).join(" ");

type Section = { title: string; body: Block[] };
type Qa = { q: string; a: Block[] };

const FAQ_TITLE = /\b(faqs?|frequently asked|common questions|questions)\b/i;
const CTA_TITLE = /\b(ready|quote|estimate|get started|contact|call us|schedule|book|next step)/i;
const BYLINE = /^(written|reviewed|reviewed and written|written and reviewed)?\s*by\s+\S/i;
const CALL = /\b(quote|estimate|call)\b|\(\d{3}\)\s?\d{3}-\d{4}/i;

/** Questions and answers of a section: its H3 (or H4) headings and the blocks under each. */
function questions(body: Block[]): { lead: Block[]; items: Qa[] } {
  const lead: Block[] = [];
  const items: Qa[] = [];
  for (const b of body) {
    if (levelOf(b) >= 3) items.push({ q: textOf(b), a: [] });
    else if (items.length) items[items.length - 1].a.push(b);
    else lead.push(b);
  }
  return { lead, items };
}

function isFaq(s: Section) {
  const qs = questions(s.body).items;
  if (!qs.length) return false;
  return FAQ_TITLE.test(s.title) || (qs.length >= 2 && qs.every((x) => x.q.endsWith("?")));
}

export type Layout = {
  intro: Block[];
  byline: PtTextBlock | null;
  sections: Section[];
  faq: { title: string; lead: Block[]; items: Qa[] } | null;
  closing: { title: string; body: Block[] } | null;
};

/** The writer's blocks sorted into the template's places. */
export function layout(blocks: Block[]): Layout {
  const intro: Block[] = [];
  const all: Section[] = [];
  for (const b of blocks) {
    if (levelOf(b) === 2 || levelOf(b) === 1) all.push({ title: textOf(b), body: [] });
    else if (all.length) all[all.length - 1].body.push(b);
    else intro.push(b);
  }
  // The byline the writer put at the top ("Written by ..."), shown as the banner's byline.
  let byline: PtTextBlock | null = null;
  const at = intro.findIndex((b) => isText(b) && !b.listItem && (b.style || "normal") === "normal" && BYLINE.test(textOf(b)) && textOf(b).length <= 160);
  if (at >= 0) byline = intro.splice(at, 1)[0] as PtTextBlock;

  let faq: Layout["faq"] = null;
  const rest: Section[] = [];
  for (const s of all) {
    if (isFaq(s)) {
      const q = questions(s.body);
      if (faq) faq.items.push(...q.items);
      else faq = { title: s.title, lead: q.lead, items: q.items };
    } else rest.push(s);
  }
  // The closing section: the last one, short, titled "Ready to ... / Get a quote ...".
  let closing: Layout["closing"] = null;
  const last = rest[rest.length - 1];
  if (last && CTA_TITLE.test(last.title) && last.body.length <= 3 && !last.body.some((b) => levelOf(b) >= 3) && !FAQ_TITLE.test(last.title)) {
    closing = { title: last.title, body: last.body };
    rest.pop();
  }
  // A call to action the writer left after the last answer goes to the closing band.
  if (faq) {
    const end = faq.items[faq.items.length - 1];
    const tail = end?.a[end.a.length - 1];
    if (end && end.a.length >= 2 && tail && isText(tail) && !tail.listItem && CALL.test(textOf(tail)) && !textOf(tail).endsWith("?")) {
      end.a.pop();
      closing = closing ? { ...closing, body: [...closing.body, tail] } : { title: "", body: [tail] };
    }
  }
  return { intro, byline, sections: rest, faq, closing };
}

/* ---------------- pieces ---------------- */

const raw = (html: string): Fields => ({ _type: "ttrHtml", tpl: "[[@html:html]]", html });
const inline = (b: PtTextBlock) => renderPortableText([{ ...b, style: "bare", listItem: undefined }]);
const textWidget = (html: string, cls = "") =>
  html ? `<div class="elementor-element elementor-widget elementor-widget-text-editor ttr-text${cls ? ` ${cls}` : ""}"><div class="elementor-widget-container">${html}</div></div>` : "";

function sanityImage(b: ImgBlock, ctx: RenderContext, sizes: string): string {
  const ref = b.asset?._ref;
  if (!ref) return "";
  const html = renderImage({ upload: { asset: { _ref: ref } }, alt: b.alt || "", attrs: 'loading="lazy" decoding="async"' }, ctx);
  return /\ssrc="/.test(html) ? html.replace("<img ", `<img sizes="${escapeAttr(sizes)}" `) : "";
}

/** The words of a section: paragraphs in the text widget, bullet lists as the site's check list, numbered lists numbered. */
function words(list: Block[], ctx: RenderContext): string {
  let out = "";
  let run: PtBlock[] = [];
  const flush = () => {
    if (run.length) out += textWidget(renderPortableText(run));
    run = [];
  };
  for (let i = 0; i < list.length; i++) {
    const b = list[i];
    if (b._type === "image") {
      flush();
      const img = sanityImage(b, ctx, "(max-width: 767px) 92vw, 820px");
      if (img) out += `<figure class="ttr-figure">${img}</figure>`;
      continue;
    }
    if (isText(b) && b.listItem === "bullet" && (b.level || 1) === 1) {
      flush();
      const items: Fields[] = [];
      while (i < list.length && isText(list[i]) && (list[i] as PtTextBlock).listItem) {
        const li = list[i] as PtTextBlock;
        if (li.listItem === "bullet" && (li.level || 1) === 1) items.push({ tpl: P.listItem, textHtml: inline(li) });
        else if (items.length) items[items.length - 1].textHtml += ` ${inline(li)}`;
        i++;
      }
      i--;
      out += renderTpl(N.list.tpl, { items }, ctx);
      continue;
    }
    const level = levelOf(b);
    if (level >= 3) {
      flush();
      out += `<h${level} class="ttr-h3">${escapeHtml(textOf(b))}</h${level}>`;
      continue;
    }
    if (b._type === "htmlBlock" || isText(b)) run.push(b as PtBlock);
  }
  flush();
  return out;
}

const node = (p: Part, fields: Fields = {}): Fields => ({ ...p, ...fields });
const h2 = (p: Part, title: string) => renderTpl(p.tpl, { title }, {} as RenderContext);
const actions = (row: Part, button: Part, phone: Part, ctx: RenderContext) =>
  renderTpl(row.tpl, { children: [node(button), node(phone)] }, ctx);

/* ---------------- photos and related services ---------------- */

type Photo = { html: (cls: Part) => string };

function photoPicker(doc: PageDoc, topic: string, ctx: RenderContext) {
  const used = new Set<string>();
  const main = (doc as Fields).mainImage as ImgBlock | undefined;
  const text = topic.toLowerCase();
  const ranked = P.photos
    .map((p, i) => ({ p, i, score: p.topics.reduce((n, t) => n + (text.includes(t) ? 1 : 0), 0) }))
    .sort((a, b) => b.score - a.score || a.i - b.i)
    .map((x) => x.p);
  let mainUsed = false;
  return (): Photo | null => {
    if (!mainUsed && main?.asset?._ref) {
      mainUsed = true;
      const img = sanityImage(main, ctx, "(max-width: 767px) 92vw, 600px");
      if (img) return { html: (w) => renderTpl(w.tpl.replace("[[@img:image]]", "[[@html:img]]"), { img }, ctx) };
    }
    const p = ranked.find((x) => !used.has(x.src!));
    if (!p) return null;
    used.add(p.src!);
    const { topics: _t, ...img } = p;
    void _t;
    return { html: (w) => renderTpl(w.tpl, { image: { ...img, attrs: 'loading="lazy" decoding="async" class="ttr-photo"' } }, ctx) };
  };
}

/** The site's service pages (names as in the main menu). */
export const SERVICES: { label: string; path: string; words: string[] }[] = [
  { label: "Patios and Walkways", path: "/walkway-patio-connecticut/", words: ["patio", "walkway", "paver"] },
  { label: "Retaining Walls", path: "/retaining-walls-connecticut/", words: ["retaining wall", "wall block"] },
  { label: "Stone Steps", path: "/stone-steps-connecticut/", words: ["step", "stair"] },
  { label: "Outdoor Kitchens", path: "/outdoor-kitchens-connecticut/", words: ["kitchen", "grill"] },
  { label: "Fire Features", path: "/fire-features-connecticut/", words: ["fire pit", "fireplace", "fire feature"] },
  { label: "Thinstone", path: "/thinstone-connecticut/", words: ["thinstone", "veneer"] },
  { label: "Chimney Installation and Repair", path: "/chimney-installation-and-repair-connecticut/", words: ["chimney"] },
  { label: "Paver Repairs and Maintenance", path: "/repairs-maintenance-connecticut/", words: ["repair", "maintenance"] },
  { label: "Pool", path: "/pool-builders-south-connecticut/", words: ["pool"] },
  { label: "Decks", path: "/deck-builders-connecticut/", words: ["deck"] },
  { label: "Landscaping", path: "/landscaping/", words: ["landscap", "lawn", "planting"] },
];

/** Up to four of the site's service pages on the page's topic (never the page itself). */
export function relatedServices(text: string, path: string, max = 4) {
  const t = text.toLowerCase();
  return SERVICES.map((s, i) => ({ s, i, score: s.words.reduce((n, w) => n + t.split(w).length - 1, 0) }))
    .filter((x) => x.s.path !== path)
    .sort((a, b) => Number(b.score > 0) - Number(a.score > 0) || b.score - a.score || a.i - b.i)
    .slice(0, max)
    .map((x) => x.s);
}

/* ---------------- byline and structured data ---------------- */

function authorOf(doc: PageDoc, byline: PtTextBlock | null, authors: AuthorInfo[]): AuthorInfo | null {
  let named = "";
  try {
    const j = JSON.parse(doc.seo?.schema || "null");
    const nodes = (Array.isArray(j) ? j : [j]).flatMap((x) => (Array.isArray(x?.["@graph"]) ? x["@graph"] : [x]));
    for (const n of nodes) if (n?.author?.["@type"] === "Person" && n.author.name) named = String(n.author.name);
  } catch {}
  const line = byline ? textOf(byline) : "";
  return authors.find((a) => a.name && a.name.length > 3 && (a.name === named || line.includes(a.name))) || null;
}

function bylineHtml(byline: PtTextBlock | null, author: AuthorInfo | null): string {
  const link = (name: string) => `<a href="/author/${escapeAttr(author!.slug)}/" rel="author">${escapeHtml(name)}</a>`;
  if (byline) {
    const html = inline(byline);
    const name = author ? escapeHtml(author.name) : "";
    return `<p class="ttr-byline">${author && html.includes(name) && !/<a\b/.test(html) ? html.replace(name, link(author.name)) : html}</p>`;
  }
  if (author) return `<p class="ttr-byline">By ${link(author.name)}${author.role ? `, ${escapeHtml(author.role)}` : ""}</p>`;
  return `<p class="ttr-byline">By Alpha Hardscapes</p>`;
}

/** The page's JSON-LD with FAQPage data for the accordion when it has none. */
export function withFaqData(schema: string | undefined, url: string, items: Qa[]): string | undefined {
  if (!items.length || /"FAQPage"/.test(schema || "")) return schema;
  const faq = {
    "@type": "FAQPage",
    "@id": `${url}#faq`,
    mainEntity: items.map((x) => ({ "@type": "Question", name: x.q, acceptedAnswer: { "@type": "Answer", text: plain(x.a) } })),
  };
  let j: unknown = null;
  try {
    j = schema ? JSON.parse(schema) : null;
  } catch {
    return schema;
  }
  const o = j as Record<string, unknown> | null;
  if (o && !Array.isArray(o) && Array.isArray(o["@graph"])) return JSON.stringify({ ...o, "@graph": [...(o["@graph"] as unknown[]), faq] });
  const graph = (Array.isArray(j) ? j : o ? [o] : []).map((n) => {
    const { "@context": _c, ...rest } = n as Record<string, unknown>;
    void _c;
    return rest;
  });
  return JSON.stringify({ "@context": "https://schema.org", "@graph": [...graph, faq] });
}

/* ---------------- the page (TTR-3659, direction B: "Before and after") ---------------- */

/** The site's own words for the closing band, used when the writer sent no closing section (the home page's). */
const HOME_CLOSING =
  "Ready to improve your patio, walkway, retaining wall, landscape, or outdoor living space? Contact Alpha Hardscapes for hardscaping, paver, masonry, and landscaping services across New Haven County, Fairfield County, Hartford County, and Southern Connecticut.";
const BAND_HEADING = 'Get Your Free <span style="color:#AECD38">Hardscaping &amp; Masonry</span> Quote';
const RELATED_HEADING = "Other Services We Offer";
const OWNER = { name: "Sebastian Ullrich", role: "Owner, Alpha Hardscapes", photo: "/wp-content/uploads/2026/07/sebastian-ullrich-alpha-hardscapes.jpg", cutout: "/wp-content/uploads/2025/02/alpha.png" };
/** Real before and after photos of Alpha's projects (already on the site). */
const BEFORE_AFTER = [
  { src: "/wp-content/uploads/2025/05/before-after-1-e1747756186743.png", alt: "Before and after: a stone path replaced with a paver patio by Alpha Hardscapes", w: 1303, h: 732, topics: ["patio", "paver", "walkway"] },
  { src: "/wp-content/uploads/2025/05/before-after-3-e1747756090273.png", alt: "Before and after: a front walkway rebuilt in pavers by Alpha Hardscapes", w: 1306, h: 732, topics: ["walkway", "front", "step"] },
  { src: "/wp-content/uploads/2025/05/before-after-2-e1747756221339.png", alt: "Before and after: a side yard finished with pavers by Alpha Hardscapes", w: 1308, h: 737, topics: ["patio", "yard", "wall"] },
];

/** Real Google reviews of Alpha Hardscapes, word for word (synced by TTR OS; all 5 stars). `topics` match the page's subject. */
export const REVIEWS: { name: string; text: string; topics: string[] }[] = [
  { name: "John Mucha", topics: ["patio"], text: "Alpha Hardscapes did an amazing job on a large patio project. They finished faster than expected and left the property in great shape." },
  { name: "Susan Cianci", topics: ["step", "walkway", "sidewalk", "landscap"], text: "Alpha Hardscapes did a wonderful job with our new sidewalk and steps. Also   included a big landscaping job that required the removal of old shrubbery.  The job they did was exceptional! Sebastian was very nice to deal with and you can tell he takes great pride of his business! Highly recommend their services!" },
  { name: "Stefan B", topics: ["step", "stone"], text: "Sebastian and his crew are awesome.  Very happy with the stone work they did on my front steps.  They were respectful to my home and cleaned up afterwards.  Would definitely do business with these guys again!" },
  { name: "Keith", topics: ["retaining wall", "wall"], text: "I was amazed and very pleased with the service provided by Alpha Hardscapes. The owner Sebastian is top notch. He’s also a damn good hedge trimmer! He and his crew literally worked from sun up to sun down. The job was done on the exact day he projected. The retaining wall looks outstanding and the cleanup was impeccable. Hats off to these guys!!!!" },
  { name: "Kristin", topics: ["patio", "deck"], text: "Beautiful work! We installed a patio off our deck and are very pleased we using Alpha Hardscapes. Professional company. They were able to fit us in quickly for the project and complete work in a timely matter. Would definitely recommend!" },
  { name: "Christopher Van Etten", topics: [], text: "Sebastian and his team started on time, finished the job quickly, were on-budget, and went the extra mile to make sure I was happy with the final product.  Alpha Hardscapes has my highest recomendation." },
  { name: "Lisa Dittman", topics: [], text: "A pleasure to deal with Sebastian and his team. Great communication. And the result speaks for itself. Before and after photos are dramatic. And putting my swing back in place was the extra touch of integrity." },
];

export function reviewsFor(topic: string, n = 3) {
  const t = topic.toLowerCase();
  const on = REVIEWS.filter((r) => r.topics.some((w) => t.includes(w)));
  const general = REVIEWS.filter((r) => !r.topics.length);
  const rest = REVIEWS.filter((r) => !on.includes(r) && !general.includes(r));
  return [...on, ...general, ...rest].slice(0, n);
}

const STARS = '<span class="t2-stars" aria-label="5 out of 5 stars">★★★★★</span>';
const reviewCard = (r: { name: string; text: string }, cls = "") =>
  `<figure class="t2-review ${cls}">${STARS}<blockquote>“${escapeHtml(r.text)}”</blockquote><figcaption><strong>${escapeHtml(r.name)}</strong> · Google review</figcaption></figure>`;

const img = (src: string, alt: string, w: number, h: number, extra = 'loading="lazy" decoding="async"') =>
  `<img src="${escapeAttr(src)}" alt="${escapeAttr(alt)}" width="${w}" height="${h}" ${extra}>`;

/** The site's own project photos for the page's subject (never the pool photo: Alpha does not build pools, Kia Nov 19). */
function projectPhotos(topic: string) {
  const t = topic.toLowerCase();
  return P.photos
    .filter((p) => !p.topics.includes("pool"))
    .map((p, i) => ({ p, i, score: p.topics.reduce((n, w) => n + (t.includes(w) ? 1 : 0), 0) }))
    .sort((a, b) => b.score - a.score || a.i - b.i)
    .map((x) => x.p);
}
const photoHtml = (p: ElImage & { topics?: string[] }, extra?: string) => img(String(p.src), String(p.alt || ""), Number(p.width) || 1200, Number(p.height) || 900, extra);

/** A real photo for each related service card. */
const SERVICE_PHOTO: Record<string, string> = {
  "/walkway-patio-connecticut/": "/wp-content/uploads/2025/06/patio-7.webp",
  "/retaining-walls-connecticut/": "/wp-content/uploads/2025/05/wall-block-image.webp",
  "/stone-steps-connecticut/": "/wp-content/uploads/2026/11/natural-stone-steps-connecticut-front-entry-project.jpg",
  "/fire-features-connecticut/": "/wp-content/uploads/2025/06/patio-8.webp",
  "/thinstone-connecticut/": "/wp-content/uploads/2026/11/granite-walkway-patio-connecticut.jpg",
  "/repairs-maintenance-connecticut/": "/wp-content/uploads/2025/02/alphahardscapes-image-9.webp",
};

function ownerOf(data: SiteData, doc: PageDoc, byline: PtTextBlock | null) {
  const a = authorOf(doc, byline, data.authors || []) || (data.authors || []).find((x) => /sebastian/i.test(x.name || "")) || null;
  return { href: a ? `/author/${a.slug}/` : "/about/", name: a?.name || OWNER.name };
}

const anchor = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "section";

/** The new page as a page document in the model page's frame and shell, laid out in direction B. */
export function ttrPage(doc: PageDoc, data: SiteData, ctx: RenderContext): PageDoc {
  const blocks = pageBlocks(doc as { content?: unknown; body?: unknown });
  const L = layout(blocks);
  const title = String(doc.title || "").trim() || textOf(blocks.find((b) => levelOf(b) === 1) || ({ _type: "block", children: [] } as PtTextBlock));
  const path = doc.path || ctx.path;
  const topic = `${title} ${path.replace(/[/-]+/g, " ")} ${L.sections.map((s) => s.title).join(" ")}`;
  const photos = projectPhotos(topic);
  const owner = ownerOf(data, doc, L.byline);
  const estimate = String(N.bannerButton.link || "#");
  const tel = String(N.bannerPhone.link || "tel:4752276896");
  const phone = String(N.bannerPhone.title || "(475) 227-6896");
  const buttons = (cls = "") =>
    `<div class="t2-actions ${cls}"><a class="t2-btn" href="${escapeAttr(estimate)}">Get Your Free Estimate</a><a class="t2-btn t2-btn-line" href="${escapeAttr(tel)}">${escapeHtml(phone)}</a></div>`;

  // Banner: the first short paragraph goes under the title; the rest of the opening opens the text.
  const simple = (b: Block) => isText(b) && !b.listItem && (b.style || "normal") === "normal";
  const firstPara = L.intro.findIndex(simple);
  const lead = firstPara >= 0 && plain([L.intro[firstPara]]).length <= 420 ? [L.intro[firstPara]] : [];
  const opening = L.intro.filter((b) => !lead.includes(b));
  // The writer's own byline line ("Written by ..."), with Sebastian's photo; else his name and role from the site.
  const face = img(OWNER.photo, OWNER.name, 200, 200, 'decoding="async"');
  const bylineLine = L.byline
    ? `<div class="t2-byline">${face}<span>${inline(L.byline).replace(owner.name, `<a href="${escapeAttr(owner.href)}" rel="author">${escapeHtml(owner.name)}</a>`)}</span></div>`
    : `<a class="t2-byline" href="${escapeAttr(owner.href)}">${face}<span>By <strong>${escapeHtml(owner.name)}</strong><br>${escapeHtml(OWNER.role)}</span></a>`;
  // Banner: the title beside real proof, a before and after of one of Alpha's projects (the engine's main photo when it has one).
  const t = topic.toLowerCase();
  const ba = BEFORE_AFTER.map((x, i) => ({ x, i, s: x.topics.reduce((n, w) => n + (t.includes(w) ? 1 : 0), 0) })).sort((a, b) => b.s - a.s || a.i - b.i)[0].x;
  const main = (doc as Fields).mainImage as ImgBlock | undefined;
  const mainImg = main?.asset?._ref ? sanityImage(main, ctx, "(max-width: 767px) 92vw, 620px").replace("<img ", '<img fetchpriority="high" ').replace(/loading="lazy"\s*/, "") : "";
  const proof = mainImg
    ? `<figure class="t3-proof">${mainImg}</figure>`
    : `<figure class="t3-proof">${img(ba.src, ba.alt, ba.w, ba.h, 'fetchpriority="high" decoding="async"')}<figcaption>Before and after, an Alpha Hardscapes project</figcaption></figure>`;
  const banner = `<section class="t3-hero"><div class="t2-wrap t3-hero-in"><div class="t3-hero-words">
    <h1>${escapeHtml(title)}</h1>${lead.length ? `<div class="t2-hero-lead">${renderPortableText(lead as PtBlock[])}</div>` : ""}
    ${bylineLine}
    ${buttons()}</div>${proof}</div></section>`;
  // One short review in the strip, never one of the three shown further down.
  const shown = reviewsFor(topic, 3);
  const quick = REVIEWS.filter((r) => !shown.includes(r)).sort((a, b) => a.text.length - b.text.length)[0] || shown[0];
  const strip = `<div class="t3-strip"><div class="t2-wrap"><span>${STARS}</span><span class="t3-strip-quote">“${escapeHtml(quick.text)}”</span><span class="t3-strip-who">${escapeHtml(quick.name)} · Google review</span></div></div>`;

  // The text in rows: every other long section beside a project photo.
  const parts: string[] = [];
  if (opening.length) parts.push(`<section class="t3-row t3-solo">${words(opening, ctx)}</section>`);
  let used = 0;
  let last = -2;
  L.sections.forEach((s, i) => {
    const text = `${s.title ? `<h2 id="${anchor(s.title)}">${escapeHtml(s.title)}</h2>` : ""}${words(s.body, ctx)}`;
    const long = plain(s.body).length >= 450;
    if (long && i - last >= 2 && i < L.sections.length - 1 && photos[used] && used < 3) {
      const flip = used % 2 === 1;
      parts.push(`<section class="t3-row t3-pair${flip ? " t3-flip" : ""}"><div class="t3-words">${text}</div><figure class="t2-photo t3-side">${photoHtml(photos[used++])}</figure></section>`);
      last = i;
    } else parts.push(`<section class="t3-row t3-solo">${text}</section>`);
  });
  const body = `<div class="t2-wrap t3-body">${parts.join("")}</div>`;

  // Recent projects: the site's own photos on the subject that the rows did not use.
  const gallery = photos.slice(used, used + 4);
  const galleryHtml = gallery.length >= 3
    ? `<section class="t2-band"><div class="t2-wrap"><h2 class="t3-h">Recent <span>Alpha Hardscapes</span> projects</h2><div class="t3-gallery">${gallery.map((p) => `<figure>${photoHtml(p)}</figure>`).join("")}</div></div></section>`
    : "";

  // A featured Google review on the subject, two more beside it.
  const [featured, ...more] = reviewsFor(topic, 3);
  const reviews = `<section class="t2-wrap t3-reviews"><figure class="t3-featured">${STARS}<blockquote>“${escapeHtml(featured.text)}”</blockquote><figcaption><strong>${escapeHtml(featured.name)}</strong> · Google review</figcaption></figure><div class="t3-more">${more.map((r) => reviewCard(r)).join("")}</div></section>`;

  // Where Alpha works, in the site's own words.
  const areas = `<section class="t3-areas"><div class="t2-wrap"><p class="t2-eyebrow">Where we work</p><p class="t3-areas-words">${escapeHtml(HOME_CLOSING.replace(/^.*?services across /, "Hardscaping, paver, masonry, and landscaping services across "))}</p>${buttons()}</div></section>`;
  // FAQ accordion in the site's own component, with FAQPage data.
  let faqHtml = "";
  if (L.faq && L.faq.items.length) {
    const items = L.faq.items.map((x, i) => {
      const tpl = (i === 0 ? P.accordionItem.open : P.accordionItem.closed).replace(/e-n-accordion-item-\d+/g, `e-n-accordion-item-ttr${i + 1}`).replace(/data-accordion-index="\d+"/, `data-accordion-index="${i + 1}"`);
      return { tpl, title: x.q, content: [raw(words(x.a, ctx))] };
    });
    const head = renderTpl(N.faqHead.tpl, { children: [node(N.faqH2, { title: L.faq.title })] }, ctx);
    const fbody = renderTpl(N.faqBody.tpl, { children: [raw(L.faq.lead.length ? `<div class="ttr-faq-lead">${words(L.faq.lead, ctx)}</div>` : ""), node(N.accordion, { items })] }, ctx);
    faqHtml = renderTpl(N.faq.tpl, { children: [raw(head), raw(fbody)] }, ctx);
  }

  // Related services as photo cards.
  const related = relatedServices(`${title} ${plain(blocks)}`, path).filter((s) => !/pool/i.test(s.path)).slice(0, 3);
  const relatedHtml = related.length
    ? `<section class="t2-wrap t2-related"><h2>${RELATED_HEADING}</h2><div class="t2-cards">${related
        .map((s) => `<a class="t2-svc" href="${escapeAttr(s.path)}">${SERVICE_PHOTO[s.path] ? img(SERVICE_PHOTO[s.path], s.label, 800, 600) : ""}<span>${escapeHtml(s.label)}</span></a>`)
        .join("")}</div></section>`
    : "";

  // About the author, then the site's own closing quote band.
  const authorBox = `<section class="t2-wrap"><div class="t2-author">${img(OWNER.cutout, OWNER.name, 637, 635)}<div><p class="t2-eyebrow">About the author</p><p class="t2-author-name">${escapeHtml(owner.name)}</p><p>${escapeHtml(OWNER.role)}. Alpha Hardscapes builds patios, walkways, retaining walls, stone steps, outdoor kitchens and fire features across Southern Connecticut.</p><a href="${escapeAttr(owner.href)}">More about ${escapeHtml(owner.name.split(" ")[0])} →</a></div></div></section>`;
  const bandTitle = L.closing?.title ? escapeHtml(L.closing.title) : BAND_HEADING;
  const bandBody = L.closing?.body.length ? (L.closing.body.filter((b) => b._type !== "image") as PtBlock[]) : ([{ _type: "block", style: "normal", markDefs: [], children: [span(HOME_CLOSING)] }] as PtBlock[]);
  const band = renderTpl(N.band.tpl, {
    children: [
      node(N.bandPhotoCol, { children: [node(N.bandPhoto)] }),
      node(N.bandWords, { children: [node(N.bandH2, { titleHtml: bandTitle }), raw(renderTpl(N.bandText.tpl.replace("[[@rich:body]]", "[[@html:html]]"), { html: renderPortableText(bandBody) }, ctx)), node(N.bandButton), node(N.bannerPhone)] }),
    ],
  }, ctx);

  const html = STYLE + `<div class="t2" data-ttr-direction="b">` + banner + strip + body + galleryHtml + reviews + areas + `</div>` + faqHtml + `<div class="t2">` + relatedHtml + authorBox + `</div>` + band;
  const url = doc.seo?.canonical || `https://alphahardscapes.com${path}`;
  return { ...doc, title, shell: P.shell, frameTpl: P.frameTpl, bodyClass: P.bodyClass, popups: P.popups, content: [raw(html)], seo: { ...(doc.seo || {}), schema: withFaqData(doc.seo?.schema, url, L.faq?.items || []) } } as PageDoc;
}

/* ---------------- styles (scoped to .t2; the site's own CSS styles the header, footer, FAQ and band) ---------------- */

const STYLE = `<style id="ttr-page">
.t2{--g:#AECD38;--ink:#1C1C1C;--dark:#141414;--soft:#f4f6ec;font-family:"Montserrat",Sans-serif;color:var(--ink)}
.t2 *{box-sizing:border-box}
.t2-wrap{width:100%;max-width:1244px;margin:0 auto;padding:0 20px}
.t2-hero{position:relative;min-height:560px;display:flex;align-items:flex-end;background:var(--dark);overflow:hidden}
.t2-hero-img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
.t2-hero-shade{position:absolute;inset:0;background:linear-gradient(90deg,rgba(10,10,10,.88) 0%,rgba(10,10,10,.65) 45%,rgba(10,10,10,.15) 80%)}
.t2-hero-in{position:relative;padding-top:120px;padding-bottom:56px;max-width:1244px}
.t2-hero h1{color:#fff;font-size:44px;line-height:1.15;font-weight:800;max-width:720px;margin:0}
.t2-hero-lead{color:rgba(255,255,255,.88);font-size:17px;line-height:1.6;max-width:640px;margin-top:16px}
.t2-hero-lead p{margin:0}
.t2-byline{display:inline-flex;align-items:center;gap:12px;margin-top:22px;color:rgba(255,255,255,.85);font-size:14px;line-height:1.4;text-decoration:none}
.t2-byline img{width:52px;height:52px;border-radius:50%;object-fit:cover;border:2px solid var(--g)}
.t2-byline strong,.t2-byline a{color:#fff}.t2-byline span a{text-decoration:underline;text-decoration-color:var(--g)}
.t2-actions{display:flex;flex-wrap:wrap;gap:12px;margin-top:24px}
.t2-btn{display:inline-flex;align-items:center;min-height:48px;padding:0 24px;border-radius:6px;background:var(--g);color:#111!important;font-weight:700;font-size:15px;text-decoration:none}
.t2-btn-line{background:transparent;border:2px solid var(--g);color:#fff!important}
.t2-stack{flex-direction:column}.t2-stack .t2-btn{justify-content:center}.t2-aside .t2-btn-line{color:var(--ink)!important}
.t2-trust{background:var(--soft);border-bottom:1px solid #e3e8d2}
.t2-trust .t2-wrap{display:flex;flex-wrap:wrap;gap:10px 30px;justify-content:center;padding-top:16px;padding-bottom:16px;font-size:14px;font-weight:600}
.t2-stars{color:#f5a623;letter-spacing:2px}
.t2-grid{display:grid;grid-template-columns:minmax(0,1fr) 300px;gap:64px;padding-top:56px;padding-bottom:56px}
.t2-main{max-width:780px;min-width:0}
.t2-sec{margin-bottom:44px}
.t2-sec h2,.t2-related h2,.t2-reviews h2{font-size:30px;line-height:1.25;font-weight:800;color:var(--g);margin:0 0 16px;scroll-margin-top:120px}
.t2-sec .ttr-text{font-size:17px}
.t2-photo{margin:0 0 44px;padding:10px;background:var(--soft);border-radius:22px}
.t2-photo img{display:block;width:100%;height:auto;aspect-ratio:16/10;object-fit:cover;border-radius:14px}
.t2-ba img{aspect-ratio:auto}
.t2-photo figcaption{font-size:13px;color:#555;padding:10px 6px 2px}
.t2-sticky{position:sticky;top:120px}
.t2-card{background:var(--dark);color:#fff;border-radius:18px;padding:22px;text-align:center}
.t2-card img{width:84px;height:84px;border-radius:50%;object-fit:cover;border:3px solid var(--g)}
.t2-card-name{font-weight:800;font-size:18px;margin:10px 0 0}.t2-card-role{color:rgba(255,255,255,.7);font-size:13px;margin:2px 0 6px}
.t2-card .t2-btn-line{color:#fff!important}
.t2-menu{margin-top:18px;border:1px solid #e3e8d2;border-radius:18px;padding:20px}
.t2-menu ol{margin:10px 0 0;padding-left:18px;font-size:14px;line-height:1.45}.t2-menu li{margin:6px 0}.t2-menu a{color:var(--ink);text-decoration:none}.t2-menu a:hover{color:#6d8a00}
.t2-eyebrow{font-size:12px;font-weight:700;letter-spacing:.14em;text-transform:uppercase;color:#6d8a00;margin:0}
.t2-band{background:var(--soft);padding:64px 0}
.t2-reviews h2 span{color:var(--ink)}
.t2-review-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:18px;margin-top:22px}
.t2-review{margin:0;background:#fff;border-radius:16px;padding:24px;box-shadow:0 6px 28px rgba(0,0,0,.06);display:flex;flex-direction:column}
.t2-review blockquote{margin:12px 0 0;flex:1;font-size:16px;line-height:1.6}
.t2-review figcaption{margin-top:14px;font-size:14px;color:#555}
.t2-related{padding-top:56px;padding-bottom:20px}
.t2-cards{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:18px;margin-top:18px}
.t2-svc{display:block;background:#fff;border-radius:16px;overflow:hidden;box-shadow:0 6px 28px rgba(0,0,0,.07);color:var(--ink);text-decoration:none;font-weight:700}
.t2-svc img{display:block;width:100%;aspect-ratio:16/10;height:auto;object-fit:cover}
.t2-svc span{display:block;padding:16px 18px}.t2-svc:hover span{color:#6d8a00}
.t2-author{display:flex;gap:24px;align-items:center;background:var(--soft);border-radius:20px;padding:26px;margin:36px 0 50px}
.t2-author img{width:120px;height:120px;border-radius:50%;object-fit:cover;object-position:top;background:var(--g)}
.t2-author p{margin:4px 0;font-size:15px;line-height:1.6}.t2-author-name{font-weight:800;font-size:22px!important}
.t2-author a{color:#6d8a00;font-weight:700;text-decoration:none}
.t3-hero{background:#141414;padding:56px 0}
.t3-hero-in{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.05fr);gap:48px;align-items:center}
.t3-hero h1{color:#fff;font-size:42px;line-height:1.15;font-weight:800;margin:0}
.t3-proof{margin:0;padding:10px;border-radius:22px;background:var(--g)}
.t3-proof img{display:block;width:100%;height:auto;border-radius:14px}
.t3-proof figcaption{font-size:13px;font-weight:700;color:#111;padding:8px 4px 0}
.t3-strip{background:var(--g)}
.t3-strip .t2-wrap{display:flex;flex-wrap:wrap;gap:8px 16px;align-items:center;justify-content:center;padding-top:14px;padding-bottom:14px;font-weight:600;color:#111}
.t3-strip .t2-stars{color:#111}.t3-strip-quote{font-style:italic}.t3-strip-who{font-size:13px;opacity:.75}
.t3-body{padding-top:56px;padding-bottom:30px}
.t3-row{margin:0 0 56px}.t3-solo{max-width:820px}
.t3-pair{display:grid;grid-template-columns:minmax(0,1.2fr) minmax(0,1fr);gap:48px;align-items:start}
.t3-flip .t3-words{order:2}.t3-flip .t3-side{order:1}
.t3-side{position:sticky;top:120px;margin:0}
.t3-row h2,.t3-h{font-size:30px;line-height:1.25;font-weight:800;color:var(--g);margin:0 0 16px;scroll-margin-top:120px}
.t3-h span{color:var(--ink)}
.t3-gallery{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:14px;margin-top:20px}
.t3-gallery figure{margin:0}.t3-gallery img{display:block;width:100%;aspect-ratio:1/1;height:auto;object-fit:cover;border-radius:14px}
.t3-reviews{display:grid;grid-template-columns:minmax(0,1.4fr) minmax(0,1fr);gap:18px;align-items:start;padding-top:56px;padding-bottom:56px}
.t3-featured{margin:0;background:#141414;color:#fff;border-radius:20px;padding:36px}
.t3-featured blockquote{margin:16px 0 0;font-size:22px;line-height:1.5;font-weight:600;font-style:normal;color:#fff!important;border:0;padding:0}
.t3-featured figcaption{margin-top:18px;color:rgba(255,255,255,.7);font-size:14px}.t3-featured strong{color:#fff}
.t3-more{display:grid;gap:18px}
.t3-areas{background:var(--soft);padding:48px 0}.t3-areas-words{font-size:20px;line-height:1.5;font-weight:600;max-width:880px;margin:10px 0 0}
.t3-areas .t2-btn-line{color:var(--ink)!important}
@media(max-width:1024px){.t3-hero-in,.t3-pair,.t3-reviews{grid-template-columns:1fr}.t3-flip .t3-words,.t3-flip .t3-side{order:0}.t3-side{position:static}.t3-gallery{grid-template-columns:repeat(2,minmax(0,1fr))}}
@media(max-width:767px){.t3-hero{padding:28px 0 36px}.t3-hero h1{font-size:30px}.t3-row h2,.t3-h{font-size:24px}.t3-featured{padding:24px}.t3-featured blockquote{font-size:18px}.t3-areas-words{font-size:17px}}
@media(max-width:1024px){.t2-grid{grid-template-columns:1fr;gap:20px}.t2-aside{display:none}.t2-review-grid,.t2-cards{grid-template-columns:1fr}}
@media(max-width:767px){.t2-hero{display:block;min-height:0}.t2-hero-img{position:relative;height:260px}.t2-hero-shade{display:none}.t2-hero-in{padding-top:24px;padding-bottom:32px;background:var(--dark)}.t2-hero h1{font-size:30px}
.t2-sec h2,.t2-related h2,.t2-reviews h2{font-size:24px}.t2-author{flex-direction:column;align-items:flex-start}.t2-band{padding:44px 0}.t2-grid{padding-top:36px}}
${`.ttr-h3{font-family:"Montserrat",Sans-serif;font-size:20px;font-weight:700;line-height:1.35;color:#1C1C1C;margin:26px 0 10px}
.ttr-text{color:#1C1C1C;font-size:16px;line-height:1.7}.ttr-text p{margin:0 0 1em}.ttr-text ol{margin:0 0 1em 1.3em;padding:0}.ttr-text ol li{margin:0 0 .5em}
.ttr-figure{margin:10px 0 24px}.ttr-figure img{display:block;width:100%;height:auto;border-radius:16px}
.ttr-faq-lead{margin:0 0 18px}.elementor-element-74ea682f .elementor-widget-text-editor a{color:#AECD38;text-decoration:underline}`}
</style>`;
