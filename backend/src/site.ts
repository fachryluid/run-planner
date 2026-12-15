import type { Context } from 'hono';

/** Placeholder in the built index.html for the site's origin (absolute URLs for canonical, og:url, og:image). */
export const SITE_URL_PLACEHOLDER = '__SITE_URL__';

const HOST_RE = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*(?::\d{1,5})?$/i;

/** "https://example.com" from a configured value; trailing slashes removed. Empty when invalid. */
export function normalizeSiteUrl(value: string | undefined): string {
  const raw = (value ?? '').trim();
  if (!raw) return '';
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return '';
    if (!HOST_RE.test(url.host)) return '';
    return `${url.protocol}//${url.host}`;
  } catch {
    return '';
  }
}

/**
 * The site's origin: SITE_URL when configured, otherwise the request's Host and X-Forwarded-Proto
 * (set by nginx-proxy). The Host header is only trusted when it is a plain host name, so it cannot inject markup.
 */
export function siteUrlFor(c: Context, configured: string): string {
  if (configured) return configured;
  const host = (c.req.header('x-forwarded-host') ?? c.req.header('host') ?? '').split(',')[0].trim();
  if (!HOST_RE.test(host)) return '';
  const forwarded = (c.req.header('x-forwarded-proto') ?? '').split(',')[0].trim().toLowerCase();
  const proto = forwarded === 'https' || forwarded === 'http' ? forwarded : new URL(c.req.url).protocol.replace(':', '');
  return `${proto}://${host}`;
}

/** Replaces every placeholder; with no known origin the URLs become root-relative ("/og-image.png"). */
export function injectSiteUrl(html: string, siteUrl: string): string {
  return html.split(SITE_URL_PLACEHOLDER).join(siteUrl);
}

export function robotsTxt(siteUrl: string): string {
  return ['User-agent: *', 'Allow: /', 'Disallow: /api/', '', ...(siteUrl ? [`Sitemap: ${siteUrl}/sitemap.xml`] : [])].join('\n') + '\n';
}

export function sitemapXml(siteUrl: string): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url><loc>${siteUrl}/</loc><changefreq>monthly</changefreq><priority>1.0</priority></url>
</urlset>
`;
}
