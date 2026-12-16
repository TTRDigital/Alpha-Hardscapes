# Alpha Hardscapes website

An exact copy of the WordPress site alphahardscapes.com (Astra + Elementor), rebuilt on Next.js 16 with all content in Sanity (embedded Studio at `/cms`). Built by TTR Digital Marketing.

- **Identical output:** every page prints the same HTML, CSS and scripts as the WordPress site, so it looks and behaves the same (menus, popups, sliders, FAQ accordions, gallery lightbox, forms). URLs are unchanged, and old redirects are kept in `redirects.ts`.
- **Editable:** all text, links, images, menus, reviews, FAQs, blog posts and SEO fields are in Sanity. The layout of each block stays fixed (it is stored with the block), so edits never break the design.
- **Proven:** `npm run verify` re-renders all 90 crawled URLs and compares them with the WordPress HTML, tag by tag: the migrated content is identical (90/90). The review fixes below are then applied on top by `npm run fixes`.

## Review fixes (scripts/fixes.ts)

Applied to the migrated content and published to Sanity:

- Removed two homepage sections that were hidden on every device (duplicate "Transformative Landscaping & Masonry Solutions" headings).
- Quote heading copied from the paver repair page ("Get Your Free Paver Repair & Maintenance Quote") replaced on 15 pages with a page-specific one.
- /retaining-walls-connecticut/ H1 now matches its title (Fairfield & New Haven County).
- Alt text on all content photos (from the file name or the page topic), "Alpha Hardscapes" on logos, post title on blog hero images. Decorative graphics keep `alt=""` on purpose.
- Blog index H1 and meta descriptions for the blog, categories, posts and other indexable pages that had none.
- Outdoor kitchen cost post: "Walkway & Patio Connecticut" now links to /walkway-patio-connecticut/.
- Header and footer menus use the final URLs (/landscaping/, /service-areas/).
- Footer copyright year follows the calendar (`{year}` in any text field prints the current year).
- Structured data: Yoast's graph is kept (WebPage, BreadcrumbList, WebSite, Article on posts) and its Organization is replaced with a HomeAndConstructionBusiness (phone, logo, address, hours, areas served, Facebook/Instagram, services), editable in **Site settings > Business schema**. The site search action was removed (there is no search page).
- Favicon set at the site root (favicon.ico, 32/192/512 px icons, apple-touch-icon, web manifest), rendered from the vector logo.
- Social images: a 1200x630 photo per page in `public/og/` (the homepage used a 136x118 background graphic).

## Sanity vs built-in copy (audit, TTR-1341)

`npm run audit` (read-only, no token) lists what Sanity holds against `content/seed.json`: documents missing in Sanity (what `npm run seed` would add), documents only in Sanity (never deleted), and fields that differ in documents both have (`-- --details` for every field). On 8 Nov 2026 both held the same 109 documents; the only difference is the approved page titles, descriptions and schema (`npm run titles`), which are in the built-in copy but not yet in Sanity. The live site reads Sanity (`X-Content-Source: cms`); the built-in copy is only the fallback.

`npm run staging-edits` (dry run; `-- --apply` writes `content/seed.json`) applies Kia's answers of 8-9 Nov 2026 to the built-in copy: no "licensed" or "certified" claims about Alpha ("Fully Insured" instead), the ICPI "Certified Craftsmanship" blocks removed, address 1813 Peck Ln, Cheshire, CT 06410 in the contact block and the business schema. Sanity is not changed by it: the same edits must be published there (with a write token, after Kia's go) before the live site shows them.

`npm run export` (no token, no network) writes `content/export/documents.json` (all documents, `_id` and `_type` on each, no dots in ids) and `content/export/image-manifest.json` (every photo, stylesheet-image and video path with size and whether the file exists in `public/`), for loading into Sanity from TTR OS. Photos stay file paths in the repository (`wpImage` fields), so no image upload is needed. Until the load is done, set `SITE_CONTENT=local` on preview deployments to see the built-in copy.

## Titles and descriptions (scripts/titles.ts)

Every indexable page has a title of 50 to 60 characters and a description of 120 to 160 (proposed in the audit of October 22, 2026, approved by Kia). The texts live in `scripts/titles.ts`: `npm run titles` writes them into `content/seed.json`, and `npm run titles -- --publish` sends only those SEO fields (title, description, their Open Graph copies and the page's JSON-LD node) to Sanity with `SANITY_WRITE_TOKEN`. Blog posts keep their own title without the " | Alpha Hardscapes" suffix. The home page title was 61 characters (approved as written on Oct 22) and is 59 since the Nov 21 health check: "Landscaping & Hardscaping Contractor, CT | Alpha Hardscapes".

## Blog design (October 2026)

Blog posts and the blog and category listings render through `lib/render/blog.ts` (styles and the few lines of script in `lib/render/blog-assets.ts`), inside the same header, footer and popups as every other page. A post gets a hero photo with a byline card (author photo, date, reading time), an "In short" box with the first paragraph, jump links to every section (a sticky column on desktop), section photos with captions, a numbered timeline for step lists and icon cards for option lists, a call-to-action band, FAQ cards, the related service page, the author card and three more posts. The approved text of a post is never changed. Three post fields feed it, all optional: **Related service page**, **Mid-article call to action** and **Section photos** (a photo from the site's own library, the H2 it goes before, a caption). Photos are served resized and as WebP through the Next.js image optimizer (`/_next/image/`). Posts built with other Elementor widgets (buttons, maps, galleries) keep their Elementor layout; the author pages are unchanged. Everything reads without JavaScript, and the structured data gains `wordCount`, `timeRequired` and a `FAQPage` when a post has FAQs. `npm run verify` compares pages with the WordPress HTML, so blog pages now differ on purpose.

## Speed and technical fixes at render time (lib/site/tune.ts)

Applied to every page as it is served; the CMS content is not changed.

- **Photos:** `npm run webp` (scripts/webp.ts) makes a WebP copy of every PNG/JPEG/WebP over 100 KB that a page or stylesheet uses (same width and height, kept only when at least 25% smaller: 265 MB of originals become 47 MB) and points the stylesheets at them; the page HTML is pointed at them when served. Run it again after adding images to the repo. The first section's background also gets a 1080 px copy for phones.
- **Stylesheets:** each page loads one stylesheet instead of 22 to 26. `scripts/css-bundles.mjs` joins each page skeleton's list (same files, same order) into `public/assets/css/b-<hash>.css` plus a marker `b-<hash>.css.ok`, at the start of every build and dev server (`next.config.ts`; any error stops the build). The bundles are build output and not in git; `lib/generated/css-bundles.json` maps each list to its bundle. Fail-safe: a page uses its bundle only once the marker is served by the live site (`lib/site/bundles.ts`), otherwise it keeps the original links. So after a deploy, pages switch to the bundle on their first refresh (within about 5 to 10 minutes), and previews behind Vercel's login keep the original links.
- **Popups:** a page prints only the quote popups it can open (from its links and buttons, or from another popup it opens), not all 12. None of the popups opens on its own (no timer or exit-intent trigger); one that gets a trigger in the CMS is always kept.
- **Home video:** the hero section shows the video's first frame as an `<img fetchpriority="high">` (`...-poster.webp`, made with ffmpeg) until the video plays over it, and the video starts downloading after the page has loaded.
- **Hero photo as an image (Nov 21):** on /masonry/, /walkway-patio-connecticut/, /retaining-walls-connecticut/ and /landscaping/ the first section's background photo is an `<img fetchpriority="high">` (in a `<picture>` with the 828 px phone copy under 768 px), placed over the whole section with `object-fit: cover` and centred, exactly like the CSS background it replaces; the section no longer paints the background. Same files, same crop (screenshots at 375 and 1440 px match). Other pages keep the CSS background with its preload; add a section to `HERO_IMG_SECTIONS` only after checking its background is cover and centred at every width.
- **Lazy images below the fold (Nov 21):** images from the third top-level section down to the footer get `loading="lazy"` (images that lazysizes loads are left alone), so they no longer download alongside the hero. On /masonry/ six before-and-after photos (1 MB) did.
- **Scripts:** jQuery, WordPress' hooks and i18n helpers and the combined theme script are all `defer`, in their original order. The remaining main-thread cost is the theme script's matchHeight and Slick slider setup (forced layouts); trimming it is TTR-2528.
- **Links:** internal links to an old address (a rule in `redirects.ts`) go straight to the final page.
- **Alt text:** where the CMS left it empty, the two decorative graphics used on most pages, the photo beside the closing call to action and author avatars get one. Alt text set in the CMS always wins.
- **Tables** in posts scroll inside their own box on phones instead of the whole page.
- **Authors with no posts** are `noindex` and left out of the author sitemap, like Yoast's default.

Added after the Nov 20, 2026 site sweep (TTR-2513), same rules (nothing a visitor reads or sees changes):

- **Footer link:** the "Terms & Conditions" link was saved as `terms-and-conditions/` (relative), so on every page but the home page it went to `<page>/terms-and-conditions/` and through a 301. Any link whose address is one bare slug is now made absolute from the root.
- **Decorative graphics:** the green rounded shapes and the dot pattern (`filled-bg.png`, `filled-bg-portrait.png`, `dot-grahpic.png`) are served as SVG copies in `public/assets/img/` (same size, colour, corners and dot grid, `preserveAspectRatio="none"`), so the stretched sizes Elementor gives them on phones no longer flag as stretched or low resolution.
- **Console error on every page:** the WordPress script combiner had folded a copy of GoHighLevel's number-pool (call tracking) script into the `public/assets/js` bundles. Without a location id it only sent a failing request on each page. Its auto-start is removed in the bundles (Tag Manager loads the real call tracking); the bundle URLs carry `?v=` (`SCRIPTS_VERSION` in `lib/site/tune.ts`) because `/assets` is cached for a year.
- **Phone hero images:** `npm run webp` now makes `*.p.webp` copies of section backgrounds over 60 KB, at most 828 px wide and quality 60 (the 1080 px October copies were 100 to 190 KB, the largest download before the first paint).
- **Large photos:** photos over 300 KB and wider than 1200 px get a `*.w1080.webp` copy that is added to their `srcset`, so phones at 2x to 3x stop downloading the 1440 to 2560 px original. Desktops still pick the original.
- **Layout shift:** images in the first two sections are no longer lazy (on phones Chrome laid them out 24 px tall, then pushed the page down), and the Poppins font is preloaded with Roboto and Montserrat.
- **Accessibility markup:** gallery tiles get an `aria-label`; the phone-number icon box titles (`<h3>`) get `role="none"` so the outline goes H1 to H2.
- **Caching:** `/wp-content` and `/wp-includes` (uploads, fonts, the reel video, theme scripts) are cached for a year instead of a week.

## Client project photos (Nov 2026, scripts/client-photos.ts)

Five photos the client sent (front entry with lit stone steps, granite walkway) are in `public/wp-content/uploads/2026/11/` with WordPress-style sizes. They were added without changing any layout: first in the /gallery/ filterable gallery (Paths, Stairs, Patios), one more row of four in "Featured Patio & Walkway Projects" on /walkway-patio-connecticut/, and in place of the two illustrations on /stone-steps-connecticut/ (cropped to the same 4:5 shape; same size on the page at 390 and 1440 px). The homeowner seen in one photo is cropped out. `npm run client-photos` writes them into `content/seed.json`; `-- --publish` (with `SANITY_WRITE_TOKEN`) changes only those blocks of the three pages in Sanity, keeping other CMS edits. The client's videos are converted to MP4 but not placed yet: any spot for them means a new block on a page.

## Service cards stack on phones (Dec 2026, lib/site/stack.ts)

On phones (under 768 px) the service sliders (`.service-block-wrap`, `.design-overlap-block-slider-wrapper`: /masonry/, /landscaping/, /about-us/, /retaining-walls-connecticut/) no longer show one card with arrows: the cards pile up as you scroll, like the services on the Capital Investment site. Each card sticks under the header 14 px lower than the one before, and the card underneath shrinks slightly and darkens as the next one slides over it. The theme still builds the slider; a small script then takes it apart with Slick's own `unslick` and stacks the cards. A stack whose cards are taller than the screen keeps its slider (rebuilt with the theme's settings), so no text is hidden under the next card: that is the case on /seasonal-clean-up/. Tablets, desktops and the Google Ads landing pages (Elementor canvas) are unchanged. Tests: `npm test`.

## Redirects

- `content/redirects.json` (loaded by `next.config.ts`, all 301): every redirect the live WordPress site answered when probed with ~1,350 old and alternative URLs (old slugs, renamed parents, the redirect plugin's rules, WordPress' own "did you mean" redirects), plus `/?p=ID` and `/?page_id=ID` shortlinks. 711 rules, all tested.
- `redirects.ts` adds addresses that answered 404 in October 2026 (links in three blog posts to posts that were never published, `/sitemap.xml`, `/faq/`, `/contact-us/`...), each to the closest live page.
- Any other unknown URL whose last part matches a page or post is 301'd there at request time (`lib/site/guess.ts`), like WordPress did.
- The redirect plugin's own list could not be exported without a WordPress login. If you have one, export it (Tools > Redirection, or the "Redirect Redirection" plugin screen) and add any rule missing from `content/redirects.json`.

## Draft preview (TTR OS page fixer)

TTR OS reads a page's unpublished Sanity changes before publishing them, through a signed link (same contract as the Beverly Hills site):

`GET /api/preview?path=<path>&exp=<unix seconds>&sig=<hex HMAC-SHA256 of "<path>\n<exp>">`, signed with `PREVIEW_SECRET` (or `SANITY_PREVIEW_SECRET`).

- A valid link (path `/` plus URL-safe characters, up to 300; not expired; at most 31 days ahead; 64 lowercase hex signature) turns on Next.js draft mode and redirects (307) to the path. Otherwise plain text: 503 when no secret is set, 401 for anything else. Every response: `Cache-Control: no-store`, `X-Robots-Tag: noindex`.
- `/api/preview/exit` turns draft mode off and goes to `/`.
- In draft mode, on Vercel, pages read Sanity's drafts with `SANITY_READ_TOKEN` (from the live API, not the CDN), are never cached, carry `X-Robots-Tag: noindex, nofollow` and `X-Preview: drafts`, and answer 503 rather than show the built-in copy if Sanity cannot be read.
- Without the variables nothing changes for visitors. Code: `lib/preview.ts`, `app/api/preview/`, `lib/site/data.ts`; tests: `npm test`.

## Forms

All 15 Elementor forms (homepage, landing page, opt-in, and the 12 quote popups) post to `/wp-admin/admin-ajax.php`, which is now this site's route, not WordPress. Each one was submitted end to end in a browser: lead delivered to the webhook with readable field names (Phone, Project Address, Service...), visitor redirected to the form's thank-you page. The GoHighLevel forms on the $1000-off/20%-off landing pages are GoHighLevel iframes and do not depend on WordPress.

## How it works

| Part | Where |
|---|---|
| Every public URL | `app/[[...path]]/route.ts`: loads the document for the path and renders it with `lib/site/render.ts` |
| Page skeletons (head, stylesheets, scripts) | `lib/generated/shells.json` |
| Block templates and renderer | `lib/render/template.ts` (slots like `[[@text:title]]` are filled from the CMS fields) |
| Blog grid, post header, previous/next | `lib/render/astra.ts` |
| Forms | Elementor's script posts to `/wp-admin/admin-ajax.php` as before: `app/wp-admin/admin-ajax.php/route.ts` sends the lead to GoHighLevel and/or email and redirects to the form's thank-you page |
| Sitemaps, feed, robots | `/sitemap_index.xml` (same Yoast URLs), `/feed/`, `/robots.txt` |
| Images, fonts, theme scripts | `public/wp-content/...` at the original URLs; split stylesheets in `public/assets/css`, scripts in `public/assets/js` |
| Built-in copy | `content/seed.json`: used when the CMS is empty or unreachable, and the source for `npm run seed`. Vercel preview deployments (`VERCEL_ENV=preview`, every branch except production) always render from this copy, like `SITE_CONTENT=local`, so new content on a branch can be reviewed on its preview link before it is sent to Sanity. |

## Setup

1. **Sanity project:** `7ysj6im9`, dataset `production`. The project ID is pinned in `sanity/env.ts` on purpose (a `NEXT_PUBLIC_SANITY_PROJECT_ID` meant for another site cannot redirect this one).
2. **Content (done):** all 109 documents are loaded. To reload: put an Editor token in `.env.local` as `SANITY_WRITE_TOKEN`, then `npm run seed` (adds missing documents) or `npm run seed -- --force` (overwrites the CMS with the built-in copy).
3. **CORS (done):** `http://localhost:3000`, `https://alphahardscapes.com` and `https://www.alphahardscapes.com` are allowed with credentials. Add the Vercel preview URL too (sanity.io/manage > API > CORS origins).
4. **Run locally:** `npm install`, `npm run dev`, open http://localhost:3000 and http://localhost:3000/cms.
5. **Search engines:** only alphahardscapes.com (and www) can be indexed. Every other host (the vercel.app address, preview deployments) answers with `X-Robots-Tag: noindex, nofollow` (`next.config.ts`). If the domain ever changes, update the host list there.
6. **Vercel:** import the repo, add the variables from `.env.example` (not `SANITY_WRITE_TOKEN`), deploy, then point alphahardscapes.com at it. reCAPTCHA in the forms only works on alphahardscapes.com (the site key is tied to that domain).
6. **Publish webhook:** in Sanity, API > Webhooks: URL `https://alphahardscapes.com/api/revalidate`, triggers create/update/delete, secret = `SANITY_REVALIDATE_SECRET`. Changes then go live within seconds (otherwise within 5 minutes).
7. **Form leads:** every form submission goes to the GoHighLevel inbound webhook in the `GHL_WEBHOOK_URL` env var (Vercel, production and preview). It is never written in the code: the repository is public, and `tests/lead.test.ts` fails on any webhook address. Without it the form asks the visitor to call and the server logs an error. Optional email copy: `RESEND_API_KEY` + `LEAD_EMAIL_TO`. The thank-you page of each form is set in **Site settings > Forms**.

## Editing in /cms

- **Pages** and **Blog posts**: open a page, then its sections. Each block shows its text, link and image fields. To add a block like an existing one, duplicate it (the copy keeps the design).
- **Images:** use *Replace image* on any image field. The new image is shown at the same size and crop as the old one.
- **Header, footer & popups:** the menus, phone number button, footer links and the quote popups.
- **Site settings:** forms (thank-you pages), popups, posts per blog page.
- **SEO** tab on every page and post: title, description, canonical, social image, schema.
- The *Developer* sections hold the layout templates and are read-only.

## Development

```bash
npm run dev        # local site
npm run lint       # ESLint
npm run typecheck  # TypeScript
npm run build      # production build
npm test           # unit tests (tests/*.test.ts, Node's test runner)
npm run verify -- <crawl-dir> [--server=http://localhost:3000]  # compare with the WordPress HTML
npm run fixes      # apply the review fixes to content/seed.json (after extract)
npm run titles     # page titles and descriptions into content/seed.json (-- --publish sends them to Sanity)
npm run seed -- --force  # publish content/seed.json to Sanity
npm run publish-posts -- post-5106 post-5107  # send only the named posts to Sanity (-- --dry-run to check)
```

`scripts/extract.ts` converted the crawled WordPress pages (HTML plus the WordPress REST API) into `content/seed.json` and `lib/generated/shells.json`. It is a one-off migration tool; the crawl itself is not in the repo.
