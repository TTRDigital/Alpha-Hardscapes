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
export const TTR_DESIGN_ATTR = 'data-ttr-design="alpha-v1"';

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

/* ---------------- the page ---------------- */

/** The home page's closing words, used on the band when the writer sent no closing section. */
const HOME_CLOSING =
  "Ready to improve your patio, walkway, retaining wall, landscape, or outdoor living space? Contact Alpha Hardscapes for hardscaping, paver, masonry, and landscaping services across New Haven County, Fairfield County, Hartford County, and Southern Connecticut.";
/** The band heading of the site's service area pages. */
const BAND_HEADING = 'Get Your Free <span style="color:#AECD38">Hardscaping &amp; Masonry</span> Quote';
const RELATED_HEADING = "Other Services We Offer";

/** The new page as a page document in the model page's frame and shell, with its content laid out in the site's components. */
export function ttrPage(doc: PageDoc, data: SiteData, ctx: RenderContext): PageDoc {
  const blocks = pageBlocks(doc as { content?: unknown; body?: unknown });
  const L = layout(blocks);
  const title = String(doc.title || "").trim() || textOf(blocks.find((b) => levelOf(b) === 1) || ({ _type: "block", children: [] } as PtTextBlock));
  const path = doc.path || ctx.path;
  const topic = `${title} ${path.replace(/[/-]+/g, " ")} ${L.sections.map((s) => s.title).join(" ")}`;
  const nextPhoto = photoPicker(doc, topic, ctx);
  const author = authorOf(doc, L.byline, data.authors || []);

  // 1. Banner: H1, opening text (the first paragraph when the opening is long), byline, buttons.
  // Photos and lists in the opening go below the banner, with the rest of a long opening.
  const simple = (b: Block) => isText(b) && !b.listItem && (b.style || "normal") === "normal";
  let bannerIntro = L.intro.every(simple) ? L.intro : L.intro.slice(0, Math.max(L.intro.findIndex((b) => !simple(b)), 0));
  if (plain(bannerIntro).length > 700) bannerIntro = bannerIntro.slice(0, 1);
  const lead = L.intro.slice(bannerIntro.length);
  const bannerWords = renderPortableText(bannerIntro as PtBlock[]) + bylineHtml(L.byline, author);
  const banner = renderTpl(N.banner.tpl, {
    children: [node(N.h1, { title }), raw(renderTpl(N.bannerText.tpl.replace("[[@rich:body]]", "[[@html:html]]"), { html: bannerWords }, ctx)), node(N.bannerActions, { children: [node(N.bannerButton), node(N.bannerPhone)] })],
  }, ctx);

  // 2. Sections: the first beside a photo, the rest in a reading column, the third beside a second photo when there is one.
  const out: string[] = [];
  if (lead.length) out.push(`<div class="ttr-sec"><div class="ttr-col">${words(lead, ctx)}</div></div>`);
  L.sections.forEach((s, i) => {
    const heading = s.title ? h2(N.h2, s.title) : "";
    if (i === 0) {
      const photo = nextPhoto();
      if (photo) {
        const col = renderTpl(N.photoCol.tpl, { children: [node(N.shapeA), node(N.shapeB), node(N.shapeC), raw(photo.html(N.photo))] }, ctx);
        const right = renderTpl(N.wordsCol.tpl, { children: [raw(heading + words(s.body, ctx) + actions(N.actions, N.button, N.phone, ctx))] }, ctx);
        out.push(renderTpl(N.photoSec.tpl, { children: [raw(col), raw(right)] }, ctx).replace('e-parent"', 'e-parent ttr-photo-sec"'));
        return;
      }
    }
    if (i === 2 && plain(s.body).length < 1500) {
      const photo = nextPhoto();
      if (photo) {
        const left = renderTpl(N.wordsColB.tpl, { children: [raw(h2(N.h2, s.title) + words(s.body, ctx) + actions(N.actionsB, N.buttonB, N.phoneB, ctx))] }, ctx);
        const right = renderTpl(N.photoColB.tpl, { children: [raw(photo.html(N.photoB))] }, ctx);
        out.push(renderTpl(N.photoSecB.tpl, { children: [raw(left), raw(right)] }, ctx).replace('e-parent"', 'e-parent ttr-photo-sec"'));
        return;
      }
    }
    out.push(`<div class="ttr-sec"><div class="ttr-col">${heading}${words(s.body, ctx)}</div></div>`);
  });

  // 3. FAQ accordion.
  let faqHtml = "";
  if (L.faq && L.faq.items.length) {
    const items = L.faq.items.map((x, i) => {
      const tpl = (i === 0 ? P.accordionItem.open : P.accordionItem.closed)
        .replace(/e-n-accordion-item-\d+/g, `e-n-accordion-item-ttr${i + 1}`)
        .replace(/data-accordion-index="\d+"/, `data-accordion-index="${i + 1}"`);
      return { tpl, title: x.q, content: [raw(words(x.a, ctx))] };
    });
    const head = renderTpl(N.faqHead.tpl, { children: [node(N.faqH2, { title: L.faq.title })] }, ctx);
    const body = renderTpl(N.faqBody.tpl, { children: [raw(L.faq.lead.length ? `<div class="ttr-faq-lead">${words(L.faq.lead, ctx)}</div>` : ""), node(N.accordion, { items })] }, ctx);
    faqHtml = renderTpl(N.faq.tpl, { children: [raw(head), raw(body)] }, ctx);
  }

  // 4. Other services.
  const related = relatedServices(`${title} ${plain(blocks)}`, path)
    .map((s) => ({ tpl: P.listItem, textHtml: `<a href="${escapeAttr(s.path)}">${escapeHtml(s.label)}</a>` }));
  const relatedHtml = related.length ? `<div class="ttr-sec ttr-related"><div class="ttr-col">${h2(N.h2, RELATED_HEADING)}${renderTpl(N.list.tpl, { items: related }, ctx)}</div></div>` : "";

  // 5. Closing quote band.
  const bandTitle = L.closing?.title ? escapeHtml(L.closing.title) : BAND_HEADING;
  const bandBody = L.closing?.body.length ? (L.closing.body.filter((b) => b._type !== "image") as PtBlock[]) : ([{ _type: "block", style: "normal", markDefs: [], children: [span(HOME_CLOSING)] }] as PtBlock[]);
  const band = renderTpl(N.band.tpl, {
    children: [
      node(N.bandPhotoCol, { children: [node(N.bandPhoto)] }),
      node(N.bandWords, { children: [node(N.bandH2, { titleHtml: bandTitle }), raw(renderTpl(N.bandText.tpl.replace("[[@rich:body]]", "[[@html:html]]"), { html: renderPortableText(bandBody) }, ctx)), node(N.bandButton), node(N.bannerPhone)] }),
    ],
  }, ctx);

  const html = STYLE + banner + `<div class="ttr-page">${out.join("")}</div>` + faqHtml + relatedHtml + band;
  const url = doc.seo?.canonical || `https://alphahardscapes.com${path}`;
  return {
    ...doc,
    title,
    shell: P.shell,
    frameTpl: P.frameTpl,
    bodyClass: P.bodyClass,
    popups: P.popups,
    content: [raw(html)],
    seo: { ...(doc.seo || {}), schema: withFaqData(doc.seo?.schema, url, L.faq?.items || []) },
  } as PageDoc;
}

/* ---------------- styles (only what the site's own CSS has no rule for) ---------------- */

const STYLE = `<style id="ttr-page">
.ttr-page{padding-bottom:20px}
.ttr-sec{width:100%;max-width:1244px;margin:0 auto;padding:30px 10px}
.ttr-col{max-width:860px}
.ttr-sec .elementor-widget-heading,.ttr-photo-sec .elementor-widget-heading{margin-bottom:16px}
.ttr-text{color:#1C1C1C;font-size:16px;line-height:1.7}
.ttr-text p{margin:0 0 1em}.ttr-text>.elementor-widget-container>*:last-child{margin-bottom:0}
.ttr-text ol{margin:0 0 1em 1.3em;padding:0}.ttr-text ol li{margin:0 0 .5em;padding-left:.3em}
.ttr-text ul{margin:0 0 1em 1.2em}
.ttr-sec .elementor-widget-icon-list,.ttr-photo-sec .elementor-widget-icon-list{margin:4px 0 18px}
.ttr-h3{font-family:"Montserrat",Sans-serif;font-size:20px;font-weight:700;line-height:1.35;color:#1C1C1C;margin:26px 0 10px}
.ttr-figure{margin:10px 0 24px}.ttr-figure img{display:block;width:100%;height:auto;border-radius:20px}
.ttr-photo{height:auto}
.ttr-photo-sec .ttr-text{margin-bottom:10px}
.banner-wrapper .ttr-byline{margin:14px 0 0;font-size:14px;opacity:.9}
.banner-wrapper .ttr-byline a{color:#AECD38;text-decoration:underline}
.ttr-faq-lead{margin:0 0 18px}
.elementor-element-74ea682f .elementor-widget-text-editor a{color:#AECD38;text-decoration:underline}
.ttr-answer{padding:0}
.ttr-related .elementor-icon-list-items{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px 30px}
.ttr-related .elementor-icon-list-item{margin:0!important;padding:0!important}
.ttr-related .elementor-icon-list-text a{color:#1C1C1C;font-weight:600;text-decoration:underline;text-decoration-color:#AECD38;text-underline-offset:4px}
@media(max-width:767px){.ttr-sec{padding:22px 16px}.ttr-related .elementor-icon-list-items{grid-template-columns:1fr}.ttr-h3{font-size:18px}}
</style>`;
