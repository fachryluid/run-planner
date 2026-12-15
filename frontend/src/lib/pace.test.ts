import { describe, expect, it } from 'vitest';
import { DEFAULT_PACE, estimateLabel, estimateSeconds, formatDuration, formatPace, parsePace } from './pace';

describe('pace', () => {
  it('parses mm:ss per km', () => {
    expect(parsePace(DEFAULT_PACE)).toBe(450);
    expect(parsePace(' 5:05 ')).toBe(305);
    expect(parsePace('10:00')).toBe(600);
  });

  it('rejects invalid paces', () => {
    for (const bad of ['', '7', '7:5', '7:60', 'abc', '0:30', '45:00', '-7:30']) {
      expect(parsePace(bad)).toBeNull();
    }
  });

  it('formats paces', () => {
    expect(formatPace(450)).toBe('7:30');
    expect(formatPace(305)).toBe('5:05');
  });

  it('time = distance_km × pace', () => {
    expect(estimateSeconds(3, 450)).toBe(1350);
    expect(estimateLabel(3, 450)).toBe('22:30');
    expect(estimateLabel(3.04, 450)).toBe('22:48');
    expect(estimateLabel(10, 400)).toBe('1:06:40');
  });

  it('formats durations as mm:ss or h:mm:ss', () => {
    expect(formatDuration(0)).toBe('0:00');
    expect(formatDuration(59.6)).toBe('1:00');
    expect(formatDuration(3600)).toBe('1:00:00');
    expect(formatDuration(3930)).toBe('1:05:30');
  });

  it('changing the pace changes every estimate without new data', () => {
    const distances = [2.9, 3.0, 3.2];
    const at730 = distances.map((d) => estimateLabel(d, parsePace('7:30')!));
    const at600 = distances.map((d) => estimateLabel(d, parsePace('6:00')!));
    expect(at730).toEqual(['21:45', '22:30', '24:00']);
    expect(at600).toEqual(['17:24', '18:00', '19:12']);
  });
});
