/**
 * Gallery photos added from TTR OS's edit bar (TTR-5113): Sebastian adds a photo to the Gallery, and TTR OS saves it as a Sanity photo in a
 * galleryItem whose thumbnail and link are cdn.sanity.io addresses (the item's template is the gallery's own, minus the other photo's
 * lightbox hash). This proves the page renders such an item as it renders the WordPress ones: the same tile size, the lightbox opens the
 * new photo, and the render-time tuning (WebP copies, links) leaves the cdn.sanity.io addresses alone.
 *   npm test
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { renderNodes, type RenderContext } from "../lib/render/template.ts";
import { tuneHtml } from "../lib/site/tune.ts";

const ctx: RenderContext = { path: "/gallery/", values: {}, image: { projectId: "alpha123", dataset: "production" } };
const OLD_TPL = (n: number) => ` <a class="e-gallery-item elementor-gallery-item elementor-animated-content" data-e-gallery-tags="2,3" href="[[@attr:link]]" data-elementor-open-lightbox="yes" data-elementor-lightbox-slideshow="4598457" data-elementor-lightbox-title="Patio ${n}" data-e-action-hash="#elementor-action%3Aaction%3Dlightbox%26settings%3D${n}"><div class="e-gallery-image elementor-gallery-item__image" data-thumbnail="[[@attr:thumbnail]]" data-width="1024" data-height="768" aria-label="Patio ${n}" role="img"></div> </a>`;
const CDN = "https://cdn.sanity.io/images/alpha123/production/abcdefabcdefabcdefabcdefabcdefabcdefabcd-1200x900.jpg";
const gallery = {
  _type: "elGallery",
  _key: "gal",
  tpl: '<div class="elementor-gallery__container e-gallery-container">[[@items:items]]</div>',
  items: [
    { _type: "galleryItem", _key: "a", link: "/wp-content/uploads/2025/09/IMG_0680_comp.jpg", thumbnail: "/wp-content/uploads/2025/09/IMG_0680_comp-1024x768.jpg", tpl: OLD_TPL(1) },
    // what TTR OS writes for a new photo (lib/shared/site-edit-rules.ts urlGalleryChange in ttr-portal)
    { _type: "galleryItem", _key: "b1c2d3e4f5a6", link: `${CDN}?w=2048&fit=max&auto=format`, thumbnail: `${CDN}?w=1024&h=768&fit=crop&auto=format`,
      tpl: OLD_TPL(2).replace(/\sdata-e-action-hash="[^"]*"/, "").replace(/(data-elementor-lightbox-title|aria-label)="[^"]*"/g, '$1="New patio"') },
  ],
};
const page = (body: string) => `<!doctype html><html><head></head><body><div id="content">${body}</div></body></html>`;

test("a cdn.sanity.io gallery item renders as a tile like the others, and the lightbox opens the new photo", () => {
  const html = tuneHtml(page(renderNodes([gallery], ctx)));
  const tiles = html.match(/<a class="e-gallery-item[^>]*>.*?<\/a>/g) || [];
  assert.equal(tiles.length, 2);
  const added = tiles[1];
  assert.ok(added.includes(`href="${CDN}?w=2048&amp;fit=max&amp;auto=format"`), added);
  assert.ok(added.includes(`data-thumbnail="${CDN}?w=1024&amp;h=768&amp;fit=crop&amp;auto=format"`), added);
  assert.match(added, /data-width="1024" data-height="768"/, "the same tile size as the WordPress photos");
  assert.match(added, /data-elementor-open-lightbox="yes"/);
  assert.ok(!/data-e-action-hash/.test(added), "no other photo's lightbox");
  assert.match(added, /aria-label="New patio"/);
  // Elementor opens a lightbox for a link that ends in a photo file, with or without a query
  assert.match(`${CDN}?w=2048&fit=max&auto=format`, /\.(png|jpe?g|gif|svg|webp)(\?.*)?$/i);
  // the WordPress tile still gets its WebP copy; the cdn.sanity.io one is left as it is
  assert.match(tiles[0], /IMG_0680_comp-1024x768\.jpg\.webp/);
  assert.ok(!/cdn\.sanity\.io[^"]*\.webp/.test(added));
});
