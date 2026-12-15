import { describe, expect, it } from 'vitest';
import { createApp, parseSearch } from '../src/app.js';
import { cacheKey } from '../src/cache.js';
import { haversineM, lengthM, type Coord } from '../src/geo.js';
import { custom, detourOffsetKm, detourPoint } from '../src/modes/custom.js';
import { explore } from '../src/modes/explore.js';
import { BEARINGS, roundPlan } from '../src/modes/outAndBack.js';
import { buildRequestBody, parseOrsResponse, type DirectionsRequest } from '../src/ors.js';
import { customInfo, planRoutes } from '../src/search.js';
import { fakeClient, fixtureRoute, moveTo, rotateRoute, scaleRoute } from './helpers.js';

const loop = fixtureRoute('ors-round-trip-3km.json');
const START: [number, number] = [loop.coordinates[0][0], loop.coordinates[0][1]];

/** Straight lines between the requested points, a point every ~10 m (a fake "road"). */
function straightRoute(req: DirectionsRequest): { coordinates: Coord[]; distance: number } {
  const coords: Coord[] = [];
  req.coordinates.forEach((p, i) => {
    if (i === 0) {
      coords.push([p[0], p[1], 10]);
      return;
    }
    const a = req.coordinates[i - 1];
    const steps = Math.max(1, Math.round(haversineM(a, p) / 10));
    for (let k = 1; k <= steps; k++) {
      coords.push([a[0] + ((p[0] - a[0]) * k) / steps, a[1] + ((p[1] - a[1]) * k) / steps, 10 + (k % 5)]);
    }
  });
  return { coordinates: coords, distance: lengthM(coords) };
}

const east = (from: [number, number], km: number): [number, number] => [
  from[0] + km / (111.32 * Math.cos((from[1] * Math.PI) / 180)),
  from[1],
];

describe('custom route geometry', () => {
  it('finds the offset that adds the wanted extra distance', () => {
    const h = detourOffsetKm(2, 0.5, 1);
    expect(2 * Math.hypot(1, h)).toBeCloseTo(3, 6);
    // A leg that starts and ends at the same point: out h and back h.
    expect(detourOffsetKm(0, 0.5, 2)).toBeCloseTo(1, 6);
  });

  it('places the detour point to the right or left of the leg', () => {
    const b = east(START, 2);
    const right = detourPoint(START, b, 0.5, 1, 0.5, 0);
    const left = detourPoint(START, b, 0.5, -1, 0.5, 0);
    expect(right[1]).toBeLessThan(START[1]); // heading east, right is south
    expect(left[1]).toBeGreaterThan(START[1]);
    expect(haversineM(right, [(START[0] + b[0]) / 2, START[1]])).toBeCloseTo(500, -1);
  });

  it('labels custom routes', () => {
    const b = east(START, 1);
    expect(customInfo([START, b], false)).toBe('Start → Finish');
    expect(customInfo([START, b, START], true)).toBe('1 stop · Back to start · with detour');
  });
});

describe('Custom mode', () => {
  it('without a target: the route through the points plus ORS alternatives', async () => {
    const finish = east(START, 1.5);
    const client = fakeClient((req) => {
      const main = straightRoute(req);
      const alt = straightRoute({ coordinates: [req.coordinates[0], [finish[0], finish[1] + 0.004], finish] });
      return { ...main, alternatives: [alt] };
    });
    const candidates = await custom({ client, waypoints: [START, finish], targetKm: null, quiet: false, round: 0 });
    expect(client.requests).toHaveLength(1);
    expect(client.requests[0].alternatives).toBe(3);
    expect(candidates).toHaveLength(2);
    expect(candidates[0].distanceKm).toBeCloseTo(1.5, 1);
  });

  it('with a target: adds a detour and corrects it until the route is within ±10%', async () => {
    const stop = east(START, 0.8);
    const client = fakeClient((req) => straightRoute(req));
    const candidates = await custom({ client, waypoints: [START, stop, START], targetKm: 3, quiet: true, round: 0 });
    expect(candidates.length).toBeGreaterThanOrEqual(2);
    for (const c of candidates) {
      expect(c.detour).toBe(true);
      expect(c.distanceKm).toBeGreaterThanOrEqual(2.7);
      expect(c.distanceKm).toBeLessThanOrEqual(3.3);
    }
    // Detour requests have one extra point, snapped with a wider radius.
    const detourReq = client.requests.find((r) => r.coordinates.length === 4)!;
    expect(detourReq.radiuses!.filter((r) => r === 1000)).toHaveLength(1);
    expect(detourReq.radiuses![0]).toBe(350);
    expect(client.requests.every((r) => r.quiet === true)).toBe(true);
  });

  it('keeps the direct route when it is already longer than the target', async () => {
    const finish = east(START, 5);
    const client = fakeClient((req) => straightRoute(req));
    const candidates = await custom({ client, waypoints: [START, finish], targetKm: 3, quiet: false, round: 0 });
    expect(client.requests).toHaveLength(1);
    expect(candidates).toHaveLength(1);
    expect(candidates[0].detour).toBeUndefined();
  });

  it('"Generate more" without a target makes longer variations', async () => {
    const finish = east(START, 1);
    const client = fakeClient((req) => straightRoute(req));
    const candidates = await custom({ client, waypoints: [START, finish], targetKm: null, quiet: false, round: 1 });
    expect(candidates.length).toBeGreaterThan(0);
    for (const c of candidates) {
      expect(c.detour).toBe(true);
      expect(c.distanceKm).toBeGreaterThan(1.1);
    }
  });
});

describe('Generate more', () => {
  it('Explore uses the next block of seeds', async () => {
    const client = fakeClient(() => ({ coordinates: loop.coordinates, distance: 3000 }));
    await explore({ client, start: START, targetKm: 3, quiet: false, round: 2 });
    expect(client.requests.map((r) => r.roundTrip!.seed)).toEqual([10, 11, 12, 13, 14]);
  });

  it('Out & Back turns the bearings and changes the reach', () => {
    expect(roundPlan(0).bearings).toEqual(BEARINGS);
    expect(roundPlan(1).bearings[0]).toBe(22.5);
    expect(roundPlan(2).factor).not.toBe(roundPlan(0).factor);
  });

  it('drops routes that duplicate one already shown and says when nothing new is left', async () => {
    const shapes = [0, 90, 180].map((deg) => moveTo(rotateRoute(scaleRoute(loop.coordinates, 3000), deg), START));
    let n = 0;
    const client = fakeClient(() => ({ coordinates: shapes[n++ % shapes.length], distance: 3000 }));
    const params = {
      mode: 'explore' as const,
      start: START,
      targetKm: 3,
      preferences: { avoidBusyRoads: false, preferFlat: false },
      round: 1,
      exclude: [shapes[0].map((c) => [c[0], c[1]])],
    };
    const routes = await planRoutes(client, params);
    expect(routes.length).toBe(2);
    n = 0;
    await expect(planRoutes(client, { ...params, exclude: shapes })).rejects.toThrow('No more different routes');
  });
});

describe('ORS alternatives', () => {
  it('asks for alternatives only for two points and parses every returned route', () => {
    const a: [number, number] = START;
    const b = east(START, 1);
    expect(buildRequestBody({ coordinates: [a, b], alternatives: 3 }).alternative_routes).toEqual({
      target_count: 3,
      weight_factor: 1.6,
      share_factor: 0.6,
    });
    expect(buildRequestBody({ coordinates: [a, b, a], alternatives: 3 }).alternative_routes).toBeUndefined();
    const feature = (coords: number[][]) => ({
      type: 'Feature',
      geometry: { type: 'LineString', coordinates: coords },
      properties: { summary: { distance: 100 } },
    });
    const parsed = parseOrsResponse({ features: [feature([a, b]), feature([b, a])] });
    expect(parsed.alternatives).toHaveLength(1);
  });
});

describe('request validation', () => {
  const prefs = { avoidBusyRoads: false, preferFlat: false };

  it('accepts a custom route with or without a target distance', () => {
    const b = east(START, 1);
    const p = parseSearch({ mode: 'custom', waypoints: [START, b, START], preferences: prefs });
    expect(p).toMatchObject({ mode: 'custom', start: START, targetKm: null, round: 0, exclude: [] });
    expect(parseSearch({ mode: 'custom', waypoints: [START, b], targetKm: 5, preferences: prefs })?.targetKm).toBe(5);
  });

  it('rejects bad custom points, rounds and exclude lists', () => {
    expect(parseSearch({ mode: 'custom', waypoints: [START], preferences: prefs })).toBeNull();
    expect(parseSearch({ mode: 'custom', waypoints: Array(11).fill(START), preferences: prefs })).toBeNull();
    expect(parseSearch({ mode: 'custom', waypoints: [START, [200, 0]], preferences: prefs })).toBeNull();
    expect(parseSearch({ mode: 'explore', start: START, preferences: prefs })).toBeNull(); // loops need a distance
    expect(parseSearch({ mode: 'explore', start: START, targetKm: 3, round: -1 })).toBeNull();
    expect(parseSearch({ mode: 'explore', start: START, targetKm: 3, round: 1.5 })).toBeNull();
    expect(parseSearch({ mode: 'explore', start: START, targetKm: 3, exclude: [[['x', 1]]] })).toBeNull();
    expect(parseSearch({ mode: 'explore', start: START, targetKm: 3, exclude: [[START, START]] })?.exclude).toHaveLength(1);
  });

  it('cache keys include the points and the round', () => {
    const base = { mode: 'custom' as const, start: START, targetKm: null, preferences: prefs, round: 0, exclude: [] };
    const k1 = cacheKey({ ...base, waypoints: [START, east(START, 1)] });
    const k2 = cacheKey({ ...base, waypoints: [START, east(START, 2)] });
    expect(k1).not.toBe(k2);
    expect(k1).toContain('|any|');
    expect(cacheKey({ ...base, waypoints: [START, east(START, 1)], round: 1 })).not.toBe(k1);
  });

  it('serves custom routes over HTTP and does not cache "Generate more" searches', async () => {
    const client = fakeClient((req) => straightRoute(req));
    const app = createApp({ getApiKey: () => 'k', createClient: () => client });
    const body = { mode: 'custom', waypoints: [START, east(START, 1.2)], preferences: prefs };
    const res = await app.request('/api/route', { method: 'POST', body: JSON.stringify(body) });
    expect(res.status).toBe(200);
    const data = (await res.json()) as { routes: { mode: string; modeInfo: string }[] };
    expect(data.routes[0]).toMatchObject({ mode: 'custom', modeInfo: 'Start → Finish' });

    const more = { ...body, round: 1, exclude: [] as number[][][] };
    await app.request('/api/route', { method: 'POST', body: JSON.stringify(more) });
    const before = client.requestCount;
    await app.request('/api/route', { method: 'POST', body: JSON.stringify({ ...more, exclude: [[START, east(START, 0.1)]] }) });
    expect(client.requestCount).toBeGreaterThan(before);
  });
});

describe('custom duplicates', () => {
  it('a detour that adds a new stretch is a different route; the same line is not', async () => {
    const { isSameCustomRoute, isDuplicate } = await import('../src/geo.js');
    const b = east(START, 1);
    const direct = straightRoute({ coordinates: [START, b] }).coordinates;
    const detour = straightRoute({ coordinates: [START, b, [b[0], b[1] + 0.004], b] }).coordinates;
    expect(isDuplicate(direct, detour)).toBe(true);
    expect(isSameCustomRoute(direct, detour)).toBe(false);
    expect(isSameCustomRoute(direct, direct)).toBe(true);
  });
});
