# ad-landing-pages (placeholder on this branch)

The real Google Ads landing pages live on the `claude/alpha-ad-pages` branch, which is the production branch of the Vercel project `alpha-ad-pages`.

That Vercel project builds from the Root Directory `ad-landing-pages`. Before this folder existed here, every push to any other branch made a failed alpha-ad-pages build ("Root Directory does not exist").

The `vercel.json` in this folder tells Vercel to skip the alpha-ad-pages build unless the branch is `claude/alpha-ad-pages`. It does not affect the main site project, which builds from the repo root.

Do not put ad page files here. Edit them on `claude/alpha-ad-pages`. See TTR-2206.
