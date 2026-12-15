import { describe, expect, it } from 'vitest';
import type { Favorite } from '../types';
import { favoritesFromJson, favoritesToJson, mergeFavorites, parseFavorite, pngFileName, todayStamp } from './storage';
import { profileFromCoords } from './profile';
import { favoriteFromView } from './routes';

const coords = Array.from({ length: 200 }, (_, i) => [106.8 + i * 0.0001, -6.2, 10 + (i % 10)]);
const fav: Favorite = {
  id: 'f1',
  name: 'Route A – North',
  mode: 'explore',
  geojson: { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: coords } },
  distanceKm: 3.02,
  ascent: 20,
  descent: 19,
  date: '2026-12-15T06:00:00.000Z',
  modeInfo: 'Repeated roads: 4%',
};

describe('favorites', () => {
  it('round-trips through export/import JSON', () => {
    const back = favoritesFromJson(favoritesToJson([fav]));
    expect(back).toEqual([{ ...fav, routeId: undefined, turnaround: undefined }]);
  });

  it('rejects files without valid favorites', () => {
    expect(() => favoritesFromJson('nope')).toThrow('This file is not valid JSON.');
    expect(() => favoritesFromJson('{"x":1}')).toThrow('No favorites found in this file.');
    expect(() => favoritesFromJson('[{"id":1}]')).toThrow('No valid favorites found in this file.');
    expect(parseFavorite({ ...fav, mode: 'walk' })).toBeNull();
  });

  it('merges imports without duplicating ids', () => {
    const { merged, added } = mergeFavorites([fav], [fav, { ...fav, id: 'f2' }]);
    expect(added).toBe(1);
    expect(merged.map((f) => f.id)).toEqual(['f1', 'f2']);
  });

  it('simplifies geometry with turf.simplify and keeps elevation', () => {
    const saved = favoriteFromView(
      {
        id: 'r1',
        name: 'Route A – North',
        mode: 'explore',
        distanceKm: 3,
        ascent: 1,
        descent: 1,
        modeInfo: '',
        coords,
        profile: [],
      },
      new Date('2026-12-15T00:00:00Z'),
    );
    const out = saved.geojson.geometry.coordinates;
    expect(out.length).toBeLessThan(coords.length);
    expect(out[0]).toEqual(coords[0]);
    expect(out.every((c) => c.length === 3)).toBe(true);
    expect(saved.date).toBe('2026-12-15T00:00:00.000Z');
    expect(saved.routeId).toBe('r1');
  });

  it('builds an elevation profile for saved routes', () => {
    const profile = profileFromCoords(coords);
    expect(profile.length).toBeLessThanOrEqual(250);
    expect(profile[0][0]).toBe(0);
    expect(profile[profile.length - 1][0]).toBeGreaterThan(2);
    // a sparse 3-point line (as left by simplify) is interpolated, not reduced to 3 points
    const sparse = profileFromCoords([[106.8, -6.2, 10], [106.81, -6.2, 30], [106.82, -6.2, 10]]);
    expect(sparse.length).toBeGreaterThan(100);
    expect(Math.max(...sparse.map((p) => p[1]))).toBeGreaterThan(25);
  });
});

describe('file names', () => {
  it('PNG name follows run-planner-3.0km-YYYY-MM-DD.png', () => {
    expect(pngFileName(3, new Date(2026, 11, 5))).toBe('run-planner-3.0km-2026-12-05.png');
    expect(pngFileName(2.96, new Date(2026, 0, 31))).toBe('run-planner-3.0km-2026-01-31.png');
    expect(todayStamp(new Date(2026, 8, 9))).toBe('2026-09-09');
  });
});
