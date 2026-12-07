/**
 * Copies the pieces of the site's own service page (/fire-features-connecticut/, page 4409) that the
 * TTR OS content page template is built from (lib/site/ttr-page.ts, TTR-3659) into
 * lib/generated/ttr-page.json: its shell and frame, the banner, the photo and text blocks, the check
 * list, the FAQ accordion and the closing quote band, plus the real project photos new pages may use.
 * Nothing on any existing page changes. Run again after the model page changes:
 *
 *   npm run ttr-page-parts
 */
import { readFileSync, writeFileSync } from "node:fs";

type Node = Record<string, unknown> & { tpl?: string; elId?: string; _type?: string };

const MODEL = "/fire-features-connecticut/";
const seed = JSON.parse(readFileSync(new URL("../content/seed.json", import.meta.url), "utf8")) as Node[];
const page = seed.find((d) => d._type === "page" && d.path === MODEL);
if (!page) throw new Error(`${MODEL} is not in content/seed.json`);

const byId = new Map<string, Node>();
const walk = (n: Node) => {
  if (n.elId) byId.set(n.elId, n);
  for (const m of String(n.tpl || "").matchAll(/\[\[@(nodes|items):(\w+)\]\]/g)) for (const c of (n[m[2]] as Node[]) || []) walk(c);
};
for (const n of page.content as Node[]) walk(n);

/** A node without its children: its template and its own fields. */
const part = (id: string): Node => {
  const n = byId.get(id);
  if (!n) throw new Error(`element ${id} is not on ${MODEL}`);
  const out: Node = {};
  for (const [k, v] of Object.entries(n)) if (!["_key", "children", "items", "content", "mergedIds"].includes(k)) out[k] = v;
  return out;
};

const IDS = {
  // Banner: dark band, H1, intro text, quote button and phone.
  banner: "75b45cef", h1: "7ce9c5dc", bannerText: "0f88e8e", bannerActions: "ffeb22f", bannerButton: "754c49e", bannerPhone: "280b52c",
  // Photo left, words right ("Why Choose ...").
  photoSec: "520c162e", photoCol: "4ef745ea", shapeA: "5716f206", shapeB: "3407a765", shapeC: "2b15a777", photo: "244ed5cf",
  wordsCol: "56a7664b", h2: "2f6c341", list: "7ed6af6", actions: "297b04a", button: "32503c4", phone: "55ed992",
  // Words left, photo right ("Why Invest ...").
  photoSecB: "26e3ad84", wordsColB: "565c04e2", h2B: "344ec23c", listB: "f0875bd", actionsB: "b9c5e2c", buttonB: "6af1a42", phoneB: "3742e9c", photoColB: "3f773b6", photoB: "360a82da",
  // FAQ.
  faq: "7f5be7ce", faqHead: "c80e36f", faqH2: "3c5574e1", faqBody: "1cdc011", accordion: "2862c22",
  // Closing quote band.
  band: "74ea682f", bandPhotoCol: "6a7567c2", bandPhoto: "5900aecb", bandWords: "30bcb731", bandH2: "1b4ad425", bandText: "2e1c9fad", bandButton: "1a691f24",
} as const;

const nodes = Object.fromEntries(Object.entries(IDS).map(([name, id]) => [name, part(id)]));
const listItem = ((byId.get(IDS.list)!.items as Node[])[0].tpl as string) || "";
const acc = byId.get(IDS.accordion)!.items as Node[];
const accordionItem = { open: acc[0].tpl, closed: acc[1].tpl, text: (acc[0].content as Node[])[0].tpl };

/** Real project photos from the site's service pages, by topic (Kia, Sep 11: his own photos, never AI images). */
const PHOTOS: { src: string; topics: string[] }[] = [
  { src: "/wp-content/uploads/2025/06/patio-8.webp", topics: ["patio", "paver", "outdoor living", "hardscap", "backyard"] },
  { src: "/wp-content/uploads/2025/06/walkway-photo-1.webp", topics: ["walkway", "path", "paver", "front entry"] },
  { src: "/wp-content/uploads/2025/06/patio-7.webp", topics: ["patio", "natural stone", "outdoor living"] },
  { src: "/wp-content/uploads/2026/11/front-entry-paver-walkway-granite-steps-connecticut.jpg", topics: ["step", "walkway", "granite", "front entry"] },
  { src: "/wp-content/uploads/2026/11/natural-stone-steps-connecticut-front-entry-project.jpg", topics: ["step", "stair", "natural stone", "lighting"] },
  { src: "/wp-content/uploads/2026/11/granite-walkway-patio-connecticut.jpg", topics: ["granite", "walkway", "patio", "natural stone"] },
  { src: "/wp-content/uploads/2025/02/4.png", topics: ["retaining wall", "wall", "slope"] },
  { src: "/wp-content/uploads/2025/05/wall-block-image.webp", topics: ["wall block", "retaining wall", "block"] },
  { src: "/wp-content/uploads/2025/02/6.png", topics: ["retaining wall", "stone wall", "wall"] },
  { src: "/wp-content/uploads/2026/04/IMG_8957-scaled.jpg", topics: ["pool", "swim"] },
  { src: "/wp-content/uploads/2025/02/alphahardscapes-image-9.webp", topics: ["repair", "maintenance", "masonry", "restor"] },
];
const images = new Map<string, Node>();
const findImages = (v: unknown) => {
  if (Array.isArray(v)) v.forEach(findImages);
  else if (v && typeof v === "object") {
    const o = v as Node;
    if (o._type === "wpImage" && typeof o.src === "string" && !images.has(o.src)) images.set(o.src, o);
    for (const [k, x] of Object.entries(o)) if (k !== "tpl") findImages(x);
  }
};
for (const d of seed) if (d._type === "page") findImages(d.content);
const photos = PHOTOS.map((p) => {
  const img = images.get(p.src);
  if (!img) throw new Error(`photo ${p.src} is not on any page`);
  const { src, srcset, sizes, width, height, alt } = img as Record<string, string>;
  return { src, srcset, sizes, width, height, alt, topics: p.topics };
});

const out = {
  model: MODEL,
  shell: page.shell,
  frameTpl: page.frameTpl,
  bodyClass: page.bodyClass,
  popups: page.popups,
  nodes,
  listItem,
  accordionItem,
  photos,
};
writeFileSync(new URL("../lib/generated/ttr-page.json", import.meta.url), `${JSON.stringify(out, null, 1)}\n`);
console.log(`lib/generated/ttr-page.json: ${Object.keys(nodes).length} pieces, ${photos.length} photos`);
