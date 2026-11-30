/**
 * Hidden pages: the one switch for taking a page off the site without deleting it (TTR-3340).
 *
 * Each entry is a page address and the live page its old addresses should go to instead. While a page
 * is listed here:
 *   - its address answers 404 with noindex (the site's "Page not found" page),
 *   - it is left out of the sitemaps, llms.txt, the header and footer menus and the blog's service cards,
 *   - links to it in page and post text are unwrapped (the words stay, the link goes),
 *   - every redirect in redirects.ts that pointed at it goes straight to the replacement page, in one hop.
 *
 * The page itself stays in Sanity and content/seed.json, untouched. Delete its line here to bring it back
 * exactly as it was, with its menu item, links and redirects.
 */
export const HIDDEN_PAGES: Readonly<Record<string, string>> = {
  // Kia, Nov 30, 2026: hidden until the client approves the packages page. Old addresses go to patios.
  "/outdoor-living-packages-connecticut/": "/walkway-patio-connecticut/",
};

const ORIGIN = /^https?:\/\/(?:www\.)?alphahardscapes\.com/i;

/** The site path of an href or path ("/x/", "https://alphahardscapes.com/x/#y" -> "/x/"); null when it is not one. */
function sitePath(href: string): string | null {
  const rel = href.replace(ORIGIN, "");
  if (!rel.startsWith("/") || rel.startsWith("//")) return null;
  let p = rel.split(/[?#]/)[0];
  if (!p.endsWith("/")) p += "/";
  return p.toLowerCase();
}

/** True when the href or path points at a hidden page. */
export function isHidden(href: string | undefined | null): boolean {
  if (!href) return false;
  const p = sitePath(href);
  return p !== null && Object.hasOwn(HIDDEN_PAGES, p);
}

/** Where a redirect destination should go: the replacement page if it is hidden, otherwise unchanged. */
export function liveDestination(destination: string): string {
  const p = sitePath(destination);
  return p !== null && Object.hasOwn(HIDDEN_PAGES, p) ? HIDDEN_PAGES[p] : destination;
}

/** Routed rows (pages, posts, archives) without the hidden ones: static params, sitemaps. */
export function withoutHidden<T extends { path?: string }>(rows: T[]): T[] {
  return rows.filter((r) => !isHidden(r.path));
}

/**
 * Menus (header and footer templates): drop every navItem that links to a hidden page, at any depth.
 * Returns a copy; the CMS document is not changed.
 */
export function withoutHiddenNav<T>(node: T): T {
  if (Array.isArray(node)) {
    return node
      .filter((n) => !(n && typeof n === "object" && (n as { _type?: string })._type === "navItem" && isHidden((n as { link?: string }).link)))
      .map((n) => withoutHiddenNav(n)) as T;
  }
  if (node && typeof node === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(node)) out[k] = withoutHiddenNav(v);
    return out as T;
  }
  return node;
}

const LINK = /<a\s[^>]*?href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/g;

/** Links to a hidden page in rendered HTML lose the link and keep their words. */
export function unlinkHidden(html: string): string {
  if (!Object.keys(HIDDEN_PAGES).length) return html;
  return html.replace(LINK, (m, href: string, inner: string) => (isHidden(href.replace(/&amp;/g, "&")) ? inner : m));
}
