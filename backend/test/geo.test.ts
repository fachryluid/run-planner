import { describe, expect, it } from 'vitest';
import {
  ascentDescent,
  ascentDescentOf,
  buildOutAndBack,
  compassName,
  dedupe,
  elevationProfile,
  isDuplicate,
  lengthM,
  movingAverage,
  overlapPercent,
  resample,
  withinTolerance,
  type Coord,
} from '../src/geo.js';
import { fixtureRoute, moveTo, rotateRoute } from './helpers.js';

const loop = fixtureRoute('ors-round-trip-3km.json').coordinates;
const lollipop = fixtureRoute('ors-round-trip-lollipop.json').coordinates;
const ab = fixtureRoute('ors-directions-2200m.json').coordinates;

describe('fixtures', () => {
  it('have the expected lengths', () => {
    expect(lengthM(loop)).toBeCloseTo(3000, -1);
    expect(lengthM(lollipop)).toBeCloseTo(3000, -1);
    expect(lengthM(ab)).toBeCloseTo(2200, -1);
  });
});

describe('resample', () => {
  it('places a point every 10 m including both ends', () => {
    const samples = resample(loop, 10);
    expect(samples.length).toBe(Math.floor(lengthM(loop) / 10) + 2);
    expect(samples[1].d).toBe(10);
    expect(samples[samples.length - 1].d).toBeCloseTo(lengthM(loop), 6);
    expect(samples[0].lon).toBe(loop[0][0]);
  });
});

describe('overlap %', () => {
  it('is ~0 for a clean loop (start/finish does not count as repeated)', () => {
    expect(overlapPercent(loop)).toBeLessThan(1);
  });

  it('counts the repeated stem of a lollipop route (1 km of 3 km)', () => {
    const pct = overlapPercent(lollipop);
    expect(pct).toBeGreaterThan(31);
    expect(pct).toBeLessThan(37);
  });

  it('is close to 100% for an out & back', () => {
    const ob = buildOutAndBack(ab, 1.5)!;
    const pct = overlapPercent(ob.full);
    expect(pct).toBeGreaterThan(90);
    expect(pct).toBeLessThanOrEqual(100);
  });

  it('ignores the parts of the route closer than 100 m along the route (corners)', () => {
    // A tight corner: points just before and after are within 15 m but only ~20 m apart along the route.
    const corner: Coord[] = [
      [0, 0],
      [0, 0.0009],
      [0.0009, 0.0009],
    ];
    expect(overlapPercent(corner)).toBe(0);
  });
});

describe('dedupe', () => {
  const shifted = moveTo(loop, [loop[0][0] + 0.00004, loop[0][1] + 0.00004]); // ~6 m away
  const rotated = rotateRoute(loop, 180); // same shape, opposite direction from home

  it('treats routes with >70% of points within 20 m as duplicates', () => {
    expect(isDuplicate(loop, shifted)).toBe(true);
    expect(isDuplicate(loop, [...loop].reverse())).toBe(true);
  });

  it('keeps routes that go elsewhere', () => {
    expect(isDuplicate(loop, rotated)).toBe(false);
    expect(isDuplicate(loop, lollipop)).toBe(false);
  });

  it('keeps the first (better) route of each duplicate group', () => {
    const items = [
      { name: 'best', coords: loop },
      { name: 'other', coords: rotated },
      { name: 'dupe', coords: shifted },
    ];
    expect(dedupe(items, (i) => i.coords).map((i) => i.name)).toEqual(['best', 'other']);
  });
});

describe('ascent / descent', () => {
  it('sums positive and negative changes', () => {
    expect(ascentDescentOf([10, 15, 13, 18, 18, 12])).toEqual({ ascent: 10, descent: 8 });
  });

  it('moving average keeps the mean of a window', () => {
    expect(movingAverage([0, 0, 9, 0, 0], 3)).toEqual([0, 3, 3, 3, 0]);
  });

  it('matches the rolling hill of the loop fixture (amplitude 8 m → ~16 m up and down)', () => {
    const { ascent, descent } = ascentDescent(loop);
    expect(ascent).toBeGreaterThan(14);
    expect(ascent).toBeLessThan(16.5);
    expect(descent).toBeGreaterThan(14);
    expect(descent).toBeLessThan(16.5);
  });

  it('smoothing removes GPS/DEM noise on flat ground', () => {
    const noisy = loop.map((c, i) => [c[0], c[1], 10 + (i % 2 === 0 ? 1.5 : -1.5)]);
    const raw = ascentDescentOf(noisy.map((c) => c[2]));
    const smooth = ascentDescent(noisy);
    expect(raw.ascent).toBeGreaterThan(150);
    expect(smooth.ascent).toBeLessThan(raw.ascent / 5);
  });

  it('builds an elevation profile in km with at most maxPoints (+1) points', () => {
    const profile = elevationProfile(loop, 100);
    expect(profile.length).toBeLessThanOrEqual(101);
    expect(profile[0][0]).toBe(0);
    expect(profile[profile.length - 1][0]).toBeCloseTo(3, 1);
    expect(profile[0][2]).toBeCloseTo(loop[0][0], 5);
  });
});

describe('out & back cut', () => {
  it('cuts the outbound route at exactly target/2 and returns the same way', () => {
    const ob = buildOutAndBack(ab, 1.5)!;
    expect(ob).not.toBeNull();
    expect(lengthM(ob.out)).toBeCloseTo(1500, 0);
    expect(ob.distanceKm).toBeCloseTo(3, 2);
    expect(lengthM(ob.full)).toBeCloseTo(3000, 0);
    // Starts and finishes at home.
    expect(ob.full[0]).toEqual(ab[0]);
    expect(ob.full[ob.full.length - 1]).toEqual(ab[0]);
    // Turnaround is the end of the outbound leg, with an interpolated elevation (5 m + 1 m/100 m).
    expect(ob.turnaround).toEqual(ob.out[ob.out.length - 1]);
    expect(ob.turnaround[2]).toBeCloseTo(20, 0);
    expect(ob.full.every((c) => typeof c[2] === 'number')).toBe(true);
  });

  it('uses the whole route when it is a little shorter than target/2', () => {
    const ob = buildOutAndBack(ab, 2.3)!;
    expect(ob.distanceKm).toBeCloseTo(4.4, 1);
    expect(withinTolerance(ob.distanceKm, 4.6)).toBe(true);
  });

  it('drops routes that are too short (dead ends)', () => {
    expect(buildOutAndBack(ab, 3)).toBeNull();
  });
});

describe('helpers', () => {
  it('tolerance is ±10%', () => {
    expect(withinTolerance(2.7, 3)).toBe(true);
    expect(withinTolerance(3.3, 3)).toBe(true);
    expect(withinTolerance(2.69, 3)).toBe(false);
    expect(withinTolerance(3.31, 3)).toBe(false);
  });

  it('names compass directions', () => {
    expect(compassName(0)).toBe('North');
    expect(compassName(44)).toBe('Northeast');
    expect(compassName(180)).toBe('South');
    expect(compassName(359)).toBe('North');
    expect(compassName(-90)).toBe('West');
  });
});
