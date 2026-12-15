import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import type { Context } from 'hono';
import { injectSiteUrl } from './site.js';

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json',
  '.txt': 'text/plain; charset=utf-8',
  '.woff2': 'font/woff2',
};

async function isFile(p: string): Promise<boolean> {
  try {
    return (await stat(p)).isFile();
  } catch {
    return false;
  }
}

/**
 * Serves the built frontend. index.html gets the site's absolute URL filled in (see site.ts).
 * The app has a single page: unknown paths with a file extension are 404s, other unknown paths
 * get the app with a 404 status so search engines do not index them as copies of the home page.
 */
export function staticHandler(rootDir: string, siteUrlOf: (c: Context) => string = () => '') {
  const root = path.resolve(rootDir);
  return async (c: Context) => {
    let pathname: string;
    try {
      pathname = decodeURIComponent(new URL(c.req.url).pathname);
    } catch {
      return c.text('Bad request', 400);
    }
    let file = path.resolve(root, '.' + pathname);
    if (!file.startsWith(root)) return c.text('Not found', 404);
    let status: 200 | 404 = 200;
    if (!(await isFile(file))) {
      if (path.extname(pathname)) return c.text('Not found', 404);
      if (pathname !== '/') status = 404;
      file = path.join(root, 'index.html');
    }
    if (!(await isFile(file))) {
      return c.text('Frontend build not found. Run "npm run build" in frontend/.', 404);
    }
    const ext = path.extname(file).toLowerCase();
    if (ext === '.html') {
      const html = injectSiteUrl(await readFile(file, 'utf8'), siteUrlOf(c));
      return c.body(html, status, { 'Content-Type': TYPES['.html'], 'Cache-Control': 'no-cache' });
    }
    const body = await readFile(file);
    const immutable = file.includes(`${path.sep}assets${path.sep}`);
    return c.body(body, status, {
      'Content-Type': TYPES[ext] ?? 'application/octet-stream',
      'Cache-Control': immutable ? 'public, max-age=31536000, immutable' : 'no-cache',
    });
  };
}
