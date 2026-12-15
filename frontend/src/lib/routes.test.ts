import { describe, expect, it } from 'vitest';
import { excludeLine, isClosed, renameForIndex, routeLetter } from './routes';

describe('route helpers', () => {
  it('letters routes A…Z, then AA, AB…', () => {
    expect([0, 1, 25, 26, 27].map(routeLetter)).toEqual(['A', 'B', 'Z', 'AA', 'AB']);
  });

  it('renames a route for its place in the list', () => {
    expect(renameForIndex('Route A – East', 5)).toBe('Route F – East');
    expect(renameForIndex('Morning run', 2)).toBe('Morning run');
  });

  it('tells loops from start → finish routes', () => {
    expect(isClosed([[106.8, -6.17], [106.81, -6.17], [106.8, -6.1701]])).toBe(true); // ~11 m apart
    expect(isClosed([[106.8, -6.17], [106.81, -6.17]])).toBe(false);
  });

  it('sends a light 2D copy of a route', () => {
    const coords = Array.from({ length: 200 }, (_, i) => [106.8 + i * 0.00001, -6.17, 12]);
    const line = excludeLine(coords);
    expect(line.length).toBeLessThan(10);
    expect(line[0]).toEqual([106.8, -6.17]);
    expect(line.every((p) => p.length === 2)).toBe(true);
  });
});
