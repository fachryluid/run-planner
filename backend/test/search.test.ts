import { describe, expect, it } from 'vitest';
import { createApp, parseSearch } from '../src/app.js';
import { TtlCache, cacheKey, roundStart } from '../src/cache.js';
import { lengthM } from '../src/geo.js';
import { buildRequestBody, createOrsClient, errorFromResponse, parseOrsResponse, MESSAGES } from '../src/ors.js';
import { RateLimiter } from '../src/rateLimit.js';
import { NoRoutesError, modeInfo, planRoutes, sortCandidates } from '../src/search.js';
import type { Candidate } from '../src/types.js';
import { fakeClient, fixture, fixtureRoute, rotateRoute, scaleRoute } from './helpers.js';

const loop = fixtureRoute('ors-round-trip-3km.json');
const lollipop = fixtureRoute('ors-round-trip-lollipop.json');
const START: [number, number] = [loop.coordinates[0][0], loop.coordinates[0][1]];

const cand = (over: Partial<Candidate>): Candidate => ({
  coords: loop.coordinates,
  distanceKm: 3,
  ascent: 0,
  descent: 0,
  ...over,
});

describe('ORS request/response', () => {
  it('builds the round_trip body with elevation and quiet weighting', () => {
    expect(
      buildRequestBody({ coordinates: [START], roundTrip: { length: 3000.4, points: 4, seed: 1 }, quiet: true }),
    ).toEqual({
      coordinates: [START],
      elevation: true,
      instructions: false,
      options: {
        round_trip: { length: 3000, points: 4, seed: 1 },
        profile_params: { weightings: { quiet: 1 } },
      },
    });
    expect(buildRequestBody({ coordinates: [START, START] })).toEqual({
      coordinates: [START, START],
      elevation: true,
      instructions: false,
    });
  });

  it('parses the ORS GeoJSON fixture ([lon, lat, ele])', () => {
    const route = parseOrsResponse(fixture('ors-round-trip-3km.json'));
    expect(route.distance).toBe(3000);
    expect(route.coordinates[0]).toHaveLength(3);
    expect(route.coordinates[0][0]).toBeCloseTo(106.8272, 4); // lon first
  });

  it('maps ORS errors to English messages', () => {
    expect(errorFromResponse(403, {}).message).toBe(MESSAGES.keyInvalid);
    expect(errorFromResponse(429, {}).message).toBe(MESSAGES.quota);
    expect(errorFromResponse(404, fixture('ors-error-2010.json')).kind).toBe('no_route');
    expect(errorFromResponse(500, { error: { code: 2099 } }).kind).toBe('no_route');
    expect(errorFromResponse(503, {}).kind).toBe('upstream');
  });

  it('sends the key only in the Authorization header to ORS', async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const client = createOrsClient('secret-key', {
      fetchImpl: (async (url: string, init: RequestInit) => {
        calls.push({ url, init });
        return new Response(JSON.stringify(fixture('ors-round-trip-3km.json')), { status: 200 });
      }) as unknown as typeof fetch,
    });
    const route = await client.directions({ coordinates: [START], roundTrip: { length: 3000, points: 4, seed: 1 } });
    expect(route.coordinates.length).toBeGreaterThan(100);
    expect(calls[0].url).toBe('https://api.heigit.org/openrouteservice/v2/directions/foot-walking/geojson');
    expect((calls[0].init.headers as Record<string, string>).Authorization).toBe('secret-key');
    expect(String(calls[0].init.body)).not.toContain('secret-key');
  });
});

describe('sorting and labels', () => {
  const a = cand({ overlapPct: 10, ascent: 5, distanceKm: 3.2 });
  const b = cand({ overlapPct: 2, ascent: 40, distanceKm: 2.9 });
  const c = cand({ overlapPct: 4, ascent: 10, distanceKm: 3.05 });

  it('Explore: least repeated roads first', () => {
    expect(sortCandidates([a, b, c], 'explore', 3, false)).toEqual([b, c, a]);
  });

  it('Explore + Prefer flat: combines overlap and ascent', () => {
    // ranks: overlap a2 b0 c1, ascent a0 b2 c1 → a2 b2 c2… tie broken by overlap
    const d = cand({ overlapPct: 3, ascent: 6 });
    expect(sortCandidates([a, b, c, d], 'explore', 3, true)[0]).toBe(d);
  });

  it('other modes: closest to target, or flattest with Prefer flat', () => {
    expect(sortCandidates([a, b, c], 'outAndBack', 3, false)).toEqual([c, b, a]);
    expect(sortCandidates([a, b, c], 'shortLoops', 3, true)).toEqual([a, c, b]);
  });

  it('formats mode labels', () => {
    expect(modeInfo(cand({ loopKm: 1, laps: 3, distanceKm: 3 }), 'shortLoops', 3)).toBe('1.0 km loop × 3 = 3.0 km');
    expect(modeInfo(cand({ overlapPct: 4.2 }), 'explore', 3)).toBe('Repeated roads: 4%');
    expect(modeInfo(cand({ distanceKm: 3.02 }), 'outAndBack', 3)).toBe('Turnaround at 1.5 km');
  });
});

describe('planRoutes', () => {
  it('returns up to 5 named, deduplicated Explore routes sorted by overlap', async () => {
    let n = 0;
    const client = fakeClient((req) => {
      n++;
      // seeds 0 and 1 return the same loop (duplicate); seed 2 the lollipop; others rotated loops
      const seed = req.roundTrip!.seed;
      const base = seed === 2 ? lollipop.coordinates : rotateRoute(loop.coordinates, seed <= 1 ? 0 : seed * 72);
      const coords = scaleRoute(base, req.roundTrip!.length);
      return { coordinates: coords, distance: lengthM(coords) };
    });
    const routes = await planRoutes(client, {
      mode: 'explore',
      start: START,
      targetKm: 3,
      preferences: { avoidBusyRoads: false, preferFlat: false },
      round: 0,
      exclude: [],
    });
    expect(n).toBe(5);
    expect(routes).toHaveLength(4); // one duplicate removed
    expect(routes.map((r) => r.name.slice(0, 7))).toEqual(['Route A', 'Route B', 'Route C', 'Route D']);
    expect(routes[0].name).toMatch(/^Route A – (North|Northeast|East|Southeast|South|Southwest|West|Northwest)$/);
    expect(routes[routes.length - 1].modeInfo).toMatch(/^Repeated roads: 3\d%$/);
    for (const r of routes) {
      expect(r.distanceKm).toBeGreaterThanOrEqual(2.7);
      expect(r.distanceKm).toBeLessThanOrEqual(3.3);
      expect(r.geojson.geometry.type).toBe('LineString');
      expect(r.profile.length).toBeGreaterThan(10);
    }
  });

  it('throws a friendly error when nothing is found', async () => {
    const client = fakeClient(() => {
      const coords = scaleRoute(loop.coordinates, 9000);
      return { coordinates: coords, distance: 9000 };
    });
    await expect(
      planRoutes(client, {
        mode: 'explore',
        start: START,
        targetKm: 3,
        preferences: { avoidBusyRoads: false, preferFlat: false },
        round: 0,
        exclude: [],
      }),
    ).rejects.toThrow(
      new NoRoutesError(3).message,
    );
    expect(new NoRoutesError(3).message).toBe(
      'No 3 km routes found from this point. Try moving the start point to the nearest road.',
    );
  });
});

describe('cache and rate limit', () => {
  it('cache key uses mode, rounded start, target and preferences', () => {
    const p = { mode: 'explore' as const, start: [106.82724, -6.17541] as [number, number], targetKm: 3, preferences: { avoidBusyRoads: true, preferFlat: false }, round: 0, exclude: [] };
    expect(cacheKey(p)).toBe('explore|106.8272,-6.1754|3.00|quiet|hilly');
    expect(cacheKey({ ...p, start: [106.82721, -6.17539] })).toBe(cacheKey(p));
    expect(roundStart([1.23456, 2.34567])).toEqual([1.2346, 2.3457]);
  });

  it('cache entries expire after the TTL', () => {
    let now = 0;
    const cache = new TtlCache<number>(1000, 10, () => now);
    cache.set('a', 1);
    expect(cache.get('a')).toBe(1);
    now = 1001;
    expect(cache.get('a')).toBeUndefined();
  });

  it('allows 20 searches per 10 minutes per IP', () => {
    let now = 0;
    const limiter = new RateLimiter(20, 600_000, () => now);
    for (let i = 0; i < 20; i++) expect(limiter.take('1.2.3.4').allowed).toBe(true);
    expect(limiter.take('1.2.3.4').allowed).toBe(false);
    expect(limiter.take('5.6.7.8').allowed).toBe(true);
    now = 600_001;
    expect(limiter.take('1.2.3.4').allowed).toBe(true);
  });
});

describe('HTTP API', () => {
  const body = { mode: 'explore', start: START, targetKm: 3, preferences: { avoidBusyRoads: false, preferFlat: false } };
  const post = (app: ReturnType<typeof createApp>, b: unknown = body, ip = '9.9.9.9') =>
    app.request('/api/route', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': ip },
      body: JSON.stringify(b),
    });

  it('health works without a key and reports it is missing', async () => {
    const app = createApp({ getApiKey: () => '' });
    const res = await app.request('/api/health');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: 'ok', orsKeySet: false });
  });

  it('answers "OpenRouteService API key is not set." when the key is empty', async () => {
    const app = createApp({ getApiKey: () => '' });
    const res = await post(app);
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: 'OpenRouteService API key is not set.' });
  });

  it('validates input', async () => {
    const app = createApp({ getApiKey: () => 'k', createClient: () => fakeClient(() => loop) });
    expect((await post(app, { ...body, mode: 'fly' })).status).toBe(400);
    expect((await post(app, { ...body, targetKm: 0.2 })).status).toBe(400);
    expect((await post(app, { ...body, start: [200, 0] })).status).toBe(400);
    expect(parseSearch({ ...body, targetKm: 3.456 })?.targetKm).toBe(3.46);
  });

  it('serves routes, caches repeat searches and never returns the key', async () => {
    const client = fakeClient((req) => {
      const coords = scaleRoute(rotateRoute(loop.coordinates, req.roundTrip!.seed * 72), req.roundTrip!.length);
      return { coordinates: coords, distance: lengthM(coords) };
    });
    const app = createApp({ getApiKey: () => 'super-secret', createClient: () => client });
    const first = await post(app);
    const text = await first.text();
    expect(first.status).toBe(200);
    expect(text).not.toContain('super-secret');
    const json = JSON.parse(text);
    expect(json.routes.length).toBeGreaterThanOrEqual(3);
    expect(json.cached).toBe(false);
    const second = await (await post(app)).json();
    expect(second.cached).toBe(true);
    expect(client.requests).toHaveLength(5);
  });

  it('rate limits to 20 searches per 10 minutes', async () => {
    const app = createApp({
      getApiKey: () => 'k',
      createClient: () =>
        fakeClient((req) => {
          const coords = scaleRoute(rotateRoute(loop.coordinates, req.roundTrip!.seed * 72), req.roundTrip!.length);
          return { coordinates: coords, distance: lengthM(coords) };
        }),
    });
    for (let i = 0; i < 20; i++) expect((await post(app)).status).toBe(200);
    const blocked = await post(app);
    expect(blocked.status).toBe(429);
    expect((await blocked.json()).error).toBe('Too many searches. Please wait a few minutes and try again.');
    expect((await post(app, body, '8.8.8.8')).status).toBe(200);
  });

  it('turns ORS quota errors into a 429 with an English message', async () => {
    const { OrsError } = await import('../src/ors.js');
    const app = createApp({
      getApiKey: () => 'k',
      createClient: () =>
        fakeClient(() => {
          throw new OrsError('quota', MESSAGES.quota);
        }),
    });
    const res = await post(app);
    expect(res.status).toBe(429);
    expect((await res.json()).error).toBe(MESSAGES.quota);
  });
});
