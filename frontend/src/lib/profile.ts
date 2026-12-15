import type { ProfilePoint } from '../types';

const R = 6371008.8;
const rad = (d: number) => (d * Math.PI) / 180;

export function haversineM(a: number[], b: number[]): number {
  const dLat = rad(b[1] - a[1]);
  const dLon = rad(b[0] - a[0]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[1])) * Math.cos(rad(b[1])) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function bearingDeg(a: number[], b: number[]): number {
  const y = Math.sin(rad(b[0] - a[0])) * Math.cos(rad(b[1]));
  const x =
    Math.cos(rad(a[1])) * Math.sin(rad(b[1])) - Math.sin(rad(a[1])) * Math.cos(rad(b[1])) * Math.cos(rad(b[0] - a[0]));
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

/**
 * Elevation profile from [lon, lat, ele] coordinates (used for saved favorites, whose geometry is simplified):
 * resampled along the line (elevation interpolated linearly), then smoothed with a moving average.
 */
export function profileFromCoords(coords: number[][], maxPoints = 250, window = 5): ProfilePoint[] {
  if (coords.length === 0) return [];
  const ele = (c: number[]) => (typeof c[2] === 'number' ? c[2] : 0);
  const cum = [0];
  for (let i = 1; i < coords.length; i++) cum.push(cum[i - 1] + haversineM(coords[i - 1], coords[i]));
  const total = cum[cum.length - 1];
  const n = total > 0 ? Math.min(maxPoints, Math.max(2, Math.ceil(total / 10) + 1)) : 1;
  const raw: { d: number; e: number; lon: number; lat: number }[] = [];
  let seg = 0;
  for (let k = 0; k < n; k++) {
    const d = n === 1 ? 0 : (total * k) / (n - 1);
    while (seg < coords.length - 2 && cum[seg + 1] < d) seg++;
    const a = coords[seg];
    const b = coords[Math.min(seg + 1, coords.length - 1)];
    const len = cum[Math.min(seg + 1, coords.length - 1)] - cum[seg];
    const t = len > 0 ? Math.min(1, Math.max(0, (d - cum[seg]) / len)) : 0;
    raw.push({ d, e: ele(a) + (ele(b) - ele(a)) * t, lon: a[0] + (b[0] - a[0]) * t, lat: a[1] + (b[1] - a[1]) * t });
  }
  const half = Math.floor(window / 2);
  return raw.map((p, i) => {
    let sum = 0;
    let count = 0;
    for (let j = Math.max(0, i - half); j <= Math.min(raw.length - 1, i + half); j++) {
      sum += raw[j].e;
      count++;
    }
    return [Math.round(p.d) / 1000, Math.round((sum / count) * 10) / 10, p.lon, p.lat];
  });
}

export interface Arrow {
  lat: number;
  lon: number;
  bearing: number;
}

/** Direction arrows spaced along the route (at most `maxArrows`). */
export function arrowsAlong(coords: number[][], maxArrows = 10, minSpacingM = 250): Arrow[] {
  if (coords.length < 2) return [];
  let total = 0;
  for (let i = 1; i < coords.length; i++) total += haversineM(coords[i - 1], coords[i]);
  const spacing = Math.max(minSpacingM, total / (maxArrows + 1));
  const arrows: Arrow[] = [];
  let next = spacing;
  let travelled = 0;
  for (let i = 1; i < coords.length && arrows.length < maxArrows; i++) {
    const seg = haversineM(coords[i - 1], coords[i]);
    while (seg > 0 && travelled + seg >= next && arrows.length < maxArrows) {
      const t = (next - travelled) / seg;
      const a = coords[i - 1];
      const b = coords[i];
      arrows.push({ lon: a[0] + (b[0] - a[0]) * t, lat: a[1] + (b[1] - a[1]) * t, bearing: bearingDeg(a, b) });
      next += spacing;
    }
    travelled += seg;
  }
  return arrows;
}
