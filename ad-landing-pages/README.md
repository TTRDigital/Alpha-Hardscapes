# Alpha Hardscapes ad pages (own Vercel project)

One Vercel project per ad account, apart from the SEO site. Project `alpha-ad-pages`, Root Directory `ad-landing-pages`, Framework Other.

- `content/*.json` = page content (outdoor, go). The outdoor page's line under the headline (`hero.subheadline`) and its towns list (`towns`) live outside `sections`, so a Sanity document without them keeps the JSON values. Same shape as the Sanity `landingPage` document (project 7ysj6im9). `npm run build` reads Sanity first (read only, public dataset) and falls back to these files, then writes `dist/<slug>/index.html`.
- `templates/` shared CSS, icons and page script. `scripts/render.mjs` turns content into HTML.
- Hosts (vercel.json): `outdoor.` and `paver.` serve `/outdoor`, `go.` serves `/go`; any other host (previews) serves outdoor. `/go` and `/outdoor` also work on previews.
- Form: `api/season-lead.ts` sends each lead to TTR OS (`/api/site/form`) and the GHL webhook (`GHL_SEASON_WEBHOOK_URL`, set in Vercel by a person).
- Calls: every visitor sees (472) 203-3284. Our own number swap is off (Kia, Nov 16, TTR-2206); `number.js` only clears a number an earlier visit stored. Google's forwarding number (Google Ads "Calls from a website" conversion) is Google's own tag: paste its label into `TRACKING.callLabel` in `scripts/render.mjs`; while it is empty nothing extra loads.
- Images: `python3 scripts/images.py` (Pillow) makes the smaller WebP copies in `public/images/opt/` and `templates/images.json`; render.mjs gives each listed image a srcset, width and height. Run it again when a photo is added or replaced, and commit both. The build itself needs no packages.
- Sanity: `sanity/landingPage.ts` is the schema (register in the Studio). `node scripts/seed-sanity.mjs` is a dry run; `--write` with `SANITY_WRITE_TOKEN` creates missing documents only, never overwrites.
- `held-claims.json`: claims taken off the outdoor page until Kia approves each one.
- noindex on every response and in the pages.
