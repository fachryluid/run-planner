import { Hono, type Context } from 'hono';
import { getConnInfo } from '@hono/node-server/conninfo';
import { TtlCache, cacheKey, roundStart } from './cache.js';
import { MESSAGES, OrsError, createOrsClient, type OrsClient } from './ors.js';
import { RateLimiter } from './rateLimit.js';
import { NoRoutesError, planRoutes } from './search.js';
import { normalizeSiteUrl, robotsTxt, siteUrlFor, sitemapXml } from './site.js';
import { staticHandler } from './static.js';
import { MODES, type Mode, type RouteResult, type SearchParams } from './types.js';

export const MIN_TARGET_KM = 1;
export const MAX_TARGET_KM = 30;
/** Custom mode: start + up to 8 stops + finish. */
export const MAX_WAYPOINTS = 10;
export const MAX_ROUND = 20;
/** "Generate more": how many already shown routes (and points per route) the client may send. */
export const MAX_EXCLUDE = 40;
export const MAX_EXCLUDE_POINTS = 2000;

function lonLat(value: unknown): [number, number] | null {
  if (!Array.isArray(value) || value.length < 2) return null;
  const [lon, lat] = value;
  if (typeof lon !== 'number' || typeof lat !== 'number' || !Number.isFinite(lon) || !Number.isFinite(lat)) return null;
  if (lon < -180 || lon > 180 || lat < -90 || lat > 90) return null;
  return [lon, lat];
}

function parseExclude(value: unknown): [number, number][][] | null {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > MAX_EXCLUDE) return null;
  const lines: [number, number][][] = [];
  for (const line of value) {
    if (!Array.isArray(line) || line.length > MAX_EXCLUDE_POINTS) return null;
    const points = line.map(lonLat);
    if (points.some((p) => p === null)) return null;
    if (points.length >= 2) lines.push(points as [number, number][]);
  }
  return lines;
}

export interface AppOptions {
  /** Read on every request so the key never needs to be baked in anywhere else. */
  getApiKey: () => string;
  createClient?: (apiKey: string) => OrsClient;
  staticDir?: string;
  /** Public origin, e.g. https://run.example.com (SITE_URL). Falls back to the request's host. */
  siteUrl?: string;
  cacheTtlMs?: number;
  rateLimit?: { limit: number; windowMs: number };
}

export function parseSearch(body: unknown): SearchParams | null {
  if (!body || typeof body !== 'object') return null;
  const b = body as Record<string, unknown>;
  if (!MODES.includes(b.mode as Mode)) return null;
  const mode = b.mode as Mode;

  let waypoints: [number, number][] | undefined;
  let start: [number, number] | null;
  if (mode === 'custom') {
    if (!Array.isArray(b.waypoints) || b.waypoints.length < 2 || b.waypoints.length > MAX_WAYPOINTS) return null;
    const parsed = b.waypoints.map(lonLat);
    if (parsed.some((p) => p === null)) return null;
    waypoints = parsed as [number, number][];
    start = waypoints[0];
  } else {
    if (!Array.isArray(b.start) || b.start.length !== 2) return null;
    start = lonLat(b.start);
  }
  if (!start) return null;

  // The target distance is required for loops and optional for a custom route.
  let targetKm: number | null = null;
  if (b.targetKm !== undefined && b.targetKm !== null) {
    if (typeof b.targetKm !== 'number' || !Number.isFinite(b.targetKm)) return null;
    if (b.targetKm < MIN_TARGET_KM || b.targetKm > MAX_TARGET_KM) return null;
    targetKm = Math.round(b.targetKm * 100) / 100;
  } else if (mode !== 'custom') {
    return null;
  }

  const round = b.round ?? 0;
  if (typeof round !== 'number' || !Number.isInteger(round) || round < 0 || round > MAX_ROUND) return null;
  const exclude = parseExclude(b.exclude);
  if (!exclude) return null;

  const prefs = (b.preferences ?? {}) as Record<string, unknown>;
  if (typeof prefs !== 'object') return null;
  return {
    mode,
    start,
    targetKm,
    preferences: { avoidBusyRoads: prefs.avoidBusyRoads === true, preferFlat: prefs.preferFlat === true },
    ...(waypoints ? { waypoints } : {}),
    round,
    exclude,
  };
}

/**
 * Client IP for the rate limit: the header the hosting proxy sets (Fly, Cloudflare, nginx/Caddy),
 * else the first X-Forwarded-For entry, else the socket address.
 */
function clientIp(c: Context): string {
  for (const name of ['fly-client-ip', 'cf-connecting-ip', 'x-real-ip']) {
    const value = c.req.header(name)?.trim();
    if (value) return value;
  }
  const first = c.req.header('x-forwarded-for')?.split(',')[0]?.trim();
  if (first) return first;
  try {
    return getConnInfo(c).remote.address ?? 'unknown';
  } catch {
    return 'unknown';
  }
}

export function createApp(options: AppOptions) {
  const app = new Hono();
  const cache = new TtlCache<RouteResult[]>(options.cacheTtlMs ?? 6 * 60 * 60 * 1000);
  const limiter = new RateLimiter(options.rateLimit?.limit ?? 20, options.rateLimit?.windowMs ?? 10 * 60 * 1000);
  const createClient = options.createClient ?? ((key: string) => createOrsClient(key));
  let client: OrsClient | null = null;
  let clientKey = '';

  app.get('/api/health', (c) => c.json({ status: 'ok', orsKeySet: options.getApiKey().length > 0 }));

  app.post('/api/route', async (c) => {
    const apiKey = options.getApiKey();
    if (!apiKey) return c.json({ error: MESSAGES.keyMissing }, 503);

    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return c.json({ error: 'Invalid request.' }, 400);
    }
    const parsed = parseSearch(body);
    if (!parsed) {
      return c.json(
        { error: `Invalid request. Distance must be between ${MIN_TARGET_KM} and ${MAX_TARGET_KM} km.` },
        400,
      );
    }
    const params: SearchParams = {
      ...parsed,
      start: roundStart(parsed.start),
      ...(parsed.waypoints ? { waypoints: parsed.waypoints.map(roundStart) } : {}),
    };

    const limit = limiter.take(clientIp(c));
    if (!limit.allowed) {
      c.header('Retry-After', String(limit.retryAfterSec));
      return c.json({ error: 'Too many searches. Please wait a few minutes and try again.' }, 429);
    }

    // Searches that exclude routes already shown depend on that list, so only plain searches are cached.
    const cacheable = params.exclude.length === 0;
    const key = cacheKey(params);
    const cached = cacheable ? cache.get(key) : undefined;
    if (cached) return c.json({ routes: cached, cached: true });

    if (!client || clientKey !== apiKey) {
      client = createClient(apiKey);
      clientKey = apiKey;
    }
    try {
      const routes = await planRoutes(client, params);
      if (cacheable) cache.set(key, routes);
      return c.json({ routes, cached: false });
    } catch (err) {
      if (err instanceof NoRoutesError) return c.json({ error: err.message }, 404);
      if (err instanceof OrsError) {
        if (err.kind === 'no_route') {
          return c.json({ error: new NoRoutesError(params.targetKm, params.exclude.length > 0).message }, 404);
        }
        return c.json({ error: err.message }, err.kind === 'quota' ? 429 : 502);
      }
      console.error('Route search failed:', err);
      return c.json({ error: 'Something went wrong while finding routes. Please try again.' }, 500);
    }
  });

  app.all('/api/*', (c) => c.json({ error: 'Not found.' }, 404));

  const configuredSite = normalizeSiteUrl(options.siteUrl);
  const siteUrlOf = (c: Context) => siteUrlFor(c, configuredSite);
  app.get('/robots.txt', (c) =>
    c.body(robotsTxt(siteUrlOf(c)), 200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=3600' }),
  );
  app.get('/sitemap.xml', (c) => {
    const site = siteUrlOf(c);
    if (!site) return c.text('Not found', 404);
    return c.body(sitemapXml(site), 200, { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'public, max-age=3600' });
  });

  if (options.staticDir) app.get('*', staticHandler(options.staticDir, siteUrlOf));

  return app;
}
