import { allPaths, getSite, resolve, REVALIDATE_SECONDS } from "@/lib/site/data";
import { feedXml, sitemapIndex, sitemapXml } from "@/lib/site/sitemaps";
import { guessRedirect } from "@/lib/site/guess";
import { isHidden, unlinkHidden } from "@/lib/site/hidden";
import { renderDocument } from "@/lib/site/render";
import { isPreview } from "@/lib/preview";
import { bundleServed } from "@/lib/site/bundles";
import { stylesheetBundle, tuneHtml } from "@/lib/site/tune";
import { CONVERSION_SCRIPT } from "@/lib/site/conversions";
import { dataset, projectId } from "@/sanity/env";

/**
 * The whole public site: every URL is rendered from the CMS into the same
 * HTML the WordPress site printed (see lib/site/render.ts). Pages are
 * static and refresh every 5 minutes or right after publishing.
 */

export const revalidate = 300;
export const dynamicParams = true;

export async function generateStaticParams() {
  const { fromCms } = await getSite();
  const paths = await allPaths(fromCms);
  return paths.map((p) => ({ path: p.path.split("/").filter(Boolean) }));
}

/** TTR OS editing bar script (see the GET handler). */
const REVIEW_BAR = "https://ttr-portal.vercel.app/api/site/notes/bar";
const REVIEW_BAR_LOADER = `<script>(function(){try{if(location.hash.indexOf("ttr-review=")<0&&!localStorage.getItem("ttr-review"))return}catch(e){if(location.hash.indexOf("ttr-review=")<0)return}var s=document.createElement("script");s.defer=true;s.src="${REVIEW_BAR}";document.body.appendChild(s)})()</script>`;
// TTR OS's edit bar (TTR-3857, TTR-5113): the client's "Edit your website" link from the portal opens a page with #ttr-edit=<token>; the bar then lets them
// change words and photos, and every change waits for TTR's OK before it goes live. Like the review bar, it is fetched only when the address has ttr-edit=
// after # or this browser already holds an edit token, so normal visitors download nothing extra. Only TTR OS's own host.
const EDIT_BAR = "https://portal.ttrdigitalmarketing.com/api/site/edit/bar";
const EDIT_BAR_LOADER = `<script>(function(){var k="ttr-edit",on=location.hash.indexOf(k+"=")>=0;try{on=on||!!localStorage.getItem(k)||!!sessionStorage.getItem(k)}catch(e){}if(!on)return;var s=document.createElement("script");s.defer=true;s.src="${EDIT_BAR}";document.body.appendChild(s)})()</script>`;

const SITEMAPS = new Set(["page-sitemap.xml", "post-sitemap.xml", "category-sitemap.xml", "author-sitemap.xml"]);

export async function GET(_req: Request, ctx: { params: Promise<{ path?: string[] }> }) {
  const { path: segments = [] } = await ctx.params;
  const site = await getSite();
  // Draft preview must show Sanity's content or say it cannot: never the built-in copy in its place.
  const preview = await isPreview();
  if (!site.fromCms && preview) {
    return new Response("Preview could not read Sanity (check SANITY_READ_TOKEN or SANITY_PREVIEW_TOKEN).", {
      status: 503,
      headers: { "Content-Type": "text/plain; charset=UTF-8", "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex, nofollow" },
    });
  }
  const origin = (process.env.NEXT_PUBLIC_SITE_URL || site.settings.siteUrl || "https://alphahardscapes.com").replace(/\/$/, "");

  if (segments.length === 1 && segments[0] === "sitemap_index.xml") return xml(sitemapIndex(origin, await allPaths(site.fromCms), site.data.posts));
  if (segments.length === 1 && SITEMAPS.has(segments[0])) return xml(sitemapXml(segments[0], origin, await allPaths(site.fromCms), site.data.posts));
  if (segments.length === 1 && segments[0] === "feed") return xml(feedXml(origin, site.data.posts), "application/rss+xml; charset=UTF-8");

  const path = `/${segments.map((s) => decodeURIComponent(s)).join("/")}${segments.length ? "/" : ""}`;
  const resolved = await resolve(path, site.fromCms);
  if (!resolved) return new Response("Not found", { status: 404 });
  // A hidden page (lib/site/hidden.ts) stays a 404: never guessed onto another page.
  if (resolved.kind === "notFound" && !isHidden(path)) {
    const target = guessRedirect(path, await allPaths(site.fromCms));
    if (target) return new Response(null, { status: 301, headers: { Location: target } });
  }
  // TTR OS website tracker (visits by source and form leads; no personal data). The site key is public; "off" turns it off.
  const ttrKey = process.env.NEXT_PUBLIC_TTR_SITE_KEY === "off" ? "" : process.env.NEXT_PUBLIC_TTR_SITE_KEY || "8ntBK6QgvLkKLHNYnBTF8Q";
  // Versioned address, cached for a year (TTR-2524); the key stays the same.
  const tracker = ttrKey ? `<script async src="https://portal.ttrdigitalmarketing.com/api/site/script/5a23a7758595" data-site="${ttrKey}"></script>` : "";
  // TTR OS's editing bar (the purple "Edit this page" chat). It does nothing unless the page was opened from the client's
  // private review link (#ttr-review=<token>), so it is fetched only then: in draft mode (TTR OS review links go through
  // /api/preview) the tag is printed; everywhere else, live site and Vercel previews alike, a tiny inline check adds it only
  // when the address has ttr-review= after # or this browser already holds a review token (localStorage "ttr-review").
  // Normal visitors download nothing extra. The site sends no Content-Security-Policy, so nothing blocks either host.
  const review = preview ? `<script defer src="${REVIEW_BAR}"></script>` : REVIEW_BAR_LOADER;
  // tuneHtml: Tag Manager and reCAPTCHA after the first interaction, hero image preload, font preloads, lazy footer images (lib/site/tune.ts).
  const rendered = renderDocument(resolved, site.data, path, { projectId, dataset, origin });
  // One stylesheet instead of 22 to 26, only once that bundle is known to be served (lib/site/bundles.ts).
  const bundle = stylesheetBundle(rendered);
  const cssBundle = bundle && (await bundleServed(bundle)) ? bundle : undefined;
  // Links to hidden pages (lib/site/hidden.ts) keep their words and lose the link. CONVERSION_SCRIPT: phone_call_click and generate_lead for GA4 (TTR-3457).
  const html = unlinkHidden(tuneHtml(rendered, { cssBundle })).replace("</body>", `${tracker}${CONVERSION_SCRIPT}${review}${EDIT_BAR_LOADER}</body>`);
  // Draft preview (lib/preview.ts): unpublished content is never cached or indexed.
  const draft = preview;
  return new Response(html, {
    status: resolved.kind === "notFound" ? 404 : 200,
    headers: {
      "Content-Type": "text/html; charset=UTF-8",
      "X-Content-Source": site.fromCms ? "cms" : "built-in",
      "Cache-Control": draft ? "private, no-store" : `public, s-maxage=${REVALIDATE_SECONDS}, stale-while-revalidate=86400`,
      ...(draft ? { "X-Robots-Tag": "noindex, nofollow", "X-Preview": "drafts" } : resolved.kind === "notFound" ? { "X-Robots-Tag": "noindex" } : {}),
    },
  });
}

function xml(body: string, type = "application/xml; charset=UTF-8") {
  return new Response(body, { headers: { "Content-Type": type } });
}
