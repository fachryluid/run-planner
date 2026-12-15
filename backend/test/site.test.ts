import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { injectSiteUrl, normalizeSiteUrl, robotsTxt, sitemapXml } from '../src/site.js';

function frontendDir(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'rp-site-'));
  writeFileSync(
    path.join(dir, 'index.html'),
    '<link rel="canonical" href="__SITE_URL__/"><meta property="og:image" content="__SITE_URL__/og-image.png"><div id="root"></div>',
  );
  writeFileSync(path.join(dir, 'og-image.png'), 'png');
  mkdirSync(path.join(dir, 'assets'));
  writeFileSync(path.join(dir, 'assets', 'app.js'), 'js');
  return dir;
}

const app = (siteUrl?: string) => createApp({ getApiKey: () => 'k', staticDir: frontendDir(), siteUrl });

describe('site URL helpers', () => {
  it('normalizes the configured origin', () => {
    expect(normalizeSiteUrl('https://run.example.com/')).toBe('https://run.example.com');
    expect(normalizeSiteUrl(' https://run.example.com/path ')).toBe('https://run.example.com');
    expect(normalizeSiteUrl('ftp://x.com')).toBe('');
    expect(normalizeSiteUrl('')).toBe('');
  });

  it('fills every placeholder', () => {
    expect(injectSiteUrl('a __SITE_URL__ b __SITE_URL__', 'https://x.io')).toBe('a https://x.io b https://x.io');
  });

  it('builds robots.txt and the sitemap', () => {
    expect(robotsTxt('https://x.io')).toContain('Sitemap: https://x.io/sitemap.xml');
    expect(robotsTxt('https://x.io')).toContain('Disallow: /api/');
    expect(sitemapXml('https://x.io')).toContain('<loc>https://x.io/</loc>');
  });
});

describe('serving the page', () => {
  it('uses SITE_URL for absolute URLs in index.html', async () => {
    const res = await app('https://run.example.com').request('/');
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('href="https://run.example.com/"');
    expect(html).toContain('content="https://run.example.com/og-image.png"');
    expect(html).not.toContain('__SITE_URL__');
  });

  it('falls back to the proxied host and protocol', async () => {
    const res = await app().request('/', { headers: { host: 'run.example.com', 'x-forwarded-proto': 'https' } });
    expect(await res.text()).toContain('href="https://run.example.com/"');
  });

  it('ignores a Host header that is not a plain host name', async () => {
    const res = await app().request('/', { headers: { host: 'evil.com"><script>alert(1)</script>' } });
    const html = await res.text();
    expect(html).not.toContain('<script>alert');
    expect(html).toContain('href="/"');
  });

  it('serves robots.txt and sitemap.xml', async () => {
    const a = app('https://run.example.com');
    const robots = await a.request('/robots.txt');
    expect(robots.headers.get('content-type')).toContain('text/plain');
    expect(await robots.text()).toContain('Sitemap: https://run.example.com/sitemap.xml');
    const sitemap = await a.request('/sitemap.xml');
    expect(sitemap.headers.get('content-type')).toContain('application/xml');
    expect(await sitemap.text()).toContain('<loc>https://run.example.com/</loc>');
  });

  it('answers 404 for unknown pages and files, but still shows the app for unknown pages', async () => {
    const a = app('https://run.example.com');
    const page = await a.request('/some/old/link');
    expect(page.status).toBe(404);
    expect(await page.text()).toContain('<div id="root">');
    expect((await a.request('/missing.js')).status).toBe(404);
    expect((await a.request('/og-image.png')).status).toBe(200);
    expect((await a.request('/assets/app.js')).headers.get('cache-control')).toContain('immutable');
  });
});
