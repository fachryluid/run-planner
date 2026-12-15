import { describe, expect, it } from 'vitest';
import { lengthM } from '../src/geo.js';
import { explore } from '../src/modes/explore.js';
import { outAndBack, BEARINGS } from '../src/modes/outAndBack.js';
import { collectRoundTrips, correctedLength } from '../src/modes/roundTrip.js';
import { acceptLoop, lapsFor, loopSizes, shortLoops } from '../src/modes/shortLoops.js';
import { OrsError, MESSAGES } from '../src/ors.js';
import type { ModeContext } from '../src/types.js';
import { fakeClient, fixtureRoute, rotateRoute, scaleRoute } from './helpers.js';

const loop = fixtureRoute('ors-round-trip-3km.json');
const ab = fixtureRoute('ors-directions-2200m.json');
const START: [number, number] = [loop.coordinates[0][0], loop.coordinates[0][1]];

/** Loop rotated per seed so each seed gives a different route, with length = requested × factor(seed, call). */
function loopClient(factor: (seed: number, attempt: number) => number) {
  const attempts = new Map<number, number>();
  return fakeClient((req) => {
    const seed = req.roundTrip!.seed;
    const attempt = (attempts.get(seed) ?? 0) + 1;
    attempts.set(seed, attempt);
    const coords = scaleRoute(rotateRoute(loop.coordinates, seed * 72), req.roundTrip!.length * factor(seed, attempt));
    return { coordinates: coords, distance: lengthM(coords) };
  });
}

const ctx = (client: ModeContext['client'], targetKm = 3, quiet = false): ModeContext => ({
  client,
  start: START,
  targetKm,
  quiet,
  round: 0,
});

describe('round_trip length correction', () => {
  it('computes length × target / result', () => {
    expect(correctedLength(3000, 3000, 4000)).toBe(2250);
    expect(correctedLength(2250, 3000, 2500)).toBe(2700);
  });

  it('retries out-of-tolerance results with the corrected length and stops when within ±10%', async () => {
    // ORS consistently returns loops 40% longer than requested.
    const client = loopClient(() => 1.4);
    const results = await collectRoundTrips(
      ctx(client),
      [{ length: 3000, points: 4, seed: 0, desiredM: 3000 }],
      (m) => Math.abs(m - 3000) <= 300,
      1,
    );
    expect(client.requests.map((r) => Math.round(r.roundTrip!.length))).toEqual([3000, 2143]);
    expect(results).toHaveLength(1);
    expect(results[0].attempts).toBe(2);
    expect(results[0].actualM).toBeCloseTo(3000, -1);
  });

  it('gives up after 2 retries', async () => {
    // ORS keeps returning a 6 km loop whatever length is asked for
    const client = fakeClient(() => ({ coordinates: scaleRoute(loop.coordinates, 6000), distance: 6000 }));
    const results = await collectRoundTrips(
      ctx(client),
      [{ length: 3000, points: 4, seed: 0, desiredM: 3000 }],
      (m) => Math.abs(m - 3000) <= 300,
      1,
    );
    expect(client.requests).toHaveLength(3);
    expect(results).toHaveLength(0);
  });

  it('only corrects as many candidates as still needed', async () => {
    // Seeds 0–2 are fine, seeds 3–4 come back 30% short. Needing 4 results → only one correction.
    const client = loopClient((seed) => (seed >= 3 ? 0.7 : 1));
    const seeds = [0, 1, 2, 3, 4].map((seed) => ({ length: 3000, points: 3, seed, desiredM: 3000 }));
    const results = await collectRoundTrips(ctx(client), seeds, (m) => Math.abs(m - 3000) <= 300, 4);
    expect(client.requests).toHaveLength(6);
    expect(results).toHaveLength(4);
  });

  it('skips seeds ORS cannot route but rethrows quota errors', async () => {
    const noRoute = fakeClient(() => {
      throw new OrsError('no_route', MESSAGES.noRoute);
    });
    await expect(
      collectRoundTrips(ctx(noRoute), [{ length: 3000, points: 3, seed: 0, desiredM: 3000 }], () => true, 1),
    ).resolves.toEqual([]);
    const quota = fakeClient(() => {
      throw new OrsError('quota', MESSAGES.quota);
    });
    await expect(
      collectRoundTrips(ctx(quota), [{ length: 3000, points: 3, seed: 0, desiredM: 3000 }], () => true, 1),
    ).rejects.toThrow(MESSAGES.quota);
  });
});

describe('Explore', () => {
  it('asks ORS for round trips of the target length with points 3–5 and seeds 0..4', async () => {
    const client = loopClient(() => 1.02);
    const candidates = await explore(ctx(client, 3, true));
    expect(client.requests).toHaveLength(5);
    expect(client.requests.map((r) => r.roundTrip!.seed)).toEqual([0, 1, 2, 3, 4]);
    expect(client.requests.map((r) => r.roundTrip!.points)).toEqual([3, 4, 5, 3, 4]);
    expect(client.requests.every((r) => r.roundTrip!.length === 3000 && r.quiet === true)).toBe(true);
    expect(candidates).toHaveLength(5);
    for (const c of candidates) {
      expect(c.distanceKm).toBeGreaterThanOrEqual(2.7);
      expect(c.distanceKm).toBeLessThanOrEqual(3.3);
      expect(c.overlapPct).toBeLessThan(1);
      expect(c.ascent).toBeGreaterThan(10);
    }
  });
});

describe('Short Loops', () => {
  it('picks loop sizes between 0.5 and 1 km', () => {
    expect(loopSizes(3)).toEqual([1, 0.6]);
    expect(loopSizes(2).map((x) => Number(x.toFixed(3)))).toEqual([1, 0.667]);
    for (const km of [1, 2, 3, 5, 7, 12.5, 30]) {
      for (const size of loopSizes(km)) {
        expect(size).toBeGreaterThanOrEqual(0.5);
        expect(size).toBeLessThanOrEqual(1);
      }
    }
  });

  it('chooses the number of laps closest to the target', () => {
    expect(lapsFor(1, 3)).toBe(3);
    expect(lapsFor(0.8, 3)).toBe(4);
    expect(acceptLoop(0.8, 3)).toBe(true); // 4 × 0.8 = 3.2
    expect(acceptLoop(0.85, 3)).toBe(false); // 2.55 or 3.4
    expect(acceptLoop(1.5, 3)).toBe(false); // loop too long
  });

  it('builds repeated-loop candidates with total distance, ascent and laps', async () => {
    const client = loopClient(() => 1.03);
    const candidates = await shortLoops(ctx(client, 3));
    expect(client.requests.every((r) => r.roundTrip!.points === 3)).toBe(true);
    expect(new Set(client.requests.map((r) => r.roundTrip!.seed)).size).toBe(client.requests.length);
    expect(candidates.length).toBeGreaterThanOrEqual(3);
    for (const c of candidates) {
      expect(c.laps! * c.loopKm!).toBeCloseTo(c.distanceKm, 6);
      expect(c.distanceKm).toBeGreaterThanOrEqual(2.7);
      expect(c.distanceKm).toBeLessThanOrEqual(3.3);
      expect(c.loopKm).toBeLessThanOrEqual(1.1);
    }
  });
});

describe('Out & Back', () => {
  it('routes towards 8 bearings, cuts at target/2 and drops dead ends and failures', async () => {
    const client = fakeClient((req, call) => {
      if (call === 2) throw new OrsError('no_route', MESSAGES.noRoute);
      if (call === 3) return { coordinates: ab.coordinates.slice(0, 20), distance: 475 }; // dead end
      const bearing = BEARINGS[call - 1];
      return { coordinates: rotateRoute(ab.coordinates, bearing), distance: ab.distance };
    });
    const candidates = await outAndBack(ctx(client, 3));
    expect(client.requests).toHaveLength(8);
    expect(client.requests[0].coordinates).toHaveLength(2);
    expect(client.requests[0].roundTrip).toBeUndefined();
    // straight-line distance to the destination is (3/2)/1.3 km
    const [s, d] = client.requests[0].coordinates;
    expect(lengthM([s, d])).toBeCloseTo((1500 / 1.3), -1);
    expect(candidates).toHaveLength(6);
    for (const c of candidates) {
      expect(c.distanceKm).toBeCloseTo(3, 2);
      expect(c.turnaround).toBeDefined();
    }
  });
});
