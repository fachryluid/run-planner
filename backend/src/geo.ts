import { lineString } from '@turf/helpers';
import { lineSliceAlong } from '@turf/line-slice-along';
import type { Position } from 'geojson';

/** ORS order: [lon, lat, ele?] */
export type Coord = Position;

const EARTH_RADIUS_M = 6371008.8;
const toRad = (deg: number) => (deg * Math.PI) / 180;
const toDeg = (rad: number) => (rad * 180) / Math.PI;

export function haversineM(a: Coord, b: Coord): number {
  const dLat = toRad(b[1] - a[1]);
  const dLon = toRad(b[0] - a[0]);
  const lat1 = toRad(a[1]);
  const lat2 = toRad(b[1]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function cumulativeDistances(coords: Coord[]): number[] {
  const out = new Array<number>(coords.length);
  let total = 0;
  for (let i = 0; i < coords.length; i++) {
    if (i > 0) total += haversineM(coords[i - 1], coords[i]);
    out[i] = total;
  }
  return out;
}

export function lengthM(coords: Coord[]): number {
  if (coords.length < 2) return 0;
  const cum = cumulativeDistances(coords);
  return cum[cum.length - 1];
}

export interface SamplePoint {
  lon: number;
  lat: number;
  ele: number;
  /** distance along the route in meters */
  d: number;
}

/** Points every `stepM` meters along the line (first and last vertex included). */
export function resample(coords: Coord[], stepM = 10): SamplePoint[] {
  if (coords.length === 0) return [];
  const eleOf = (c: Coord) => (typeof c[2] === 'number' ? c[2] : 0);
  if (coords.length === 1) {
    return [{ lon: coords[0][0], lat: coords[0][1], ele: eleOf(coords[0]), d: 0 }];
  }
  const cum = cumulativeDistances(coords);
  const total = cum[cum.length - 1];
  const out: SamplePoint[] = [];
  let seg = 0;
  for (let d = 0; d < total; d += stepM) {
    while (seg < coords.length - 2 && cum[seg + 1] < d) seg++;
    const segLen = cum[seg + 1] - cum[seg];
    const t = segLen > 0 ? (d - cum[seg]) / segLen : 0;
    const a = coords[seg];
    const b = coords[seg + 1];
    out.push({
      lon: a[0] + (b[0] - a[0]) * t,
      lat: a[1] + (b[1] - a[1]) * t,
      ele: eleOf(a) + (eleOf(b) - eleOf(a)) * t,
      d,
    });
  }
  const last = coords[coords.length - 1];
  out.push({ lon: last[0], lat: last[1], ele: eleOf(last), d: total });
  return out;
}

/** Centered moving average. */
export function movingAverage(values: number[], window = 7): number[] {
  const half = Math.floor(window / 2);
  const out = new Array<number>(values.length);
  for (let i = 0; i < values.length; i++) {
    let sum = 0;
    let n = 0;
    for (let j = Math.max(0, i - half); j <= Math.min(values.length - 1, i + half); j++) {
      sum += values[j];
      n++;
    }
    out[i] = sum / n;
  }
  return out;
}

/** Total ascent/descent (m) of an elevation series. */
export function ascentDescentOf(elevations: number[]): { ascent: number; descent: number } {
  let ascent = 0;
  let descent = 0;
  for (let i = 1; i < elevations.length; i++) {
    const diff = elevations[i] - elevations[i - 1];
    if (diff > 0) ascent += diff;
    else descent -= diff;
  }
  return { ascent, descent };
}

/** Smoothed elevation samples every 10 m. */
export function smoothedSamples(coords: Coord[]): SamplePoint[] {
  const samples = resample(coords, 10);
  const smooth = movingAverage(
    samples.map((s) => s.ele),
    7,
  );
  return samples.map((s, i) => ({ ...s, ele: smooth[i] }));
}

/** Ascent/descent after resampling every 10 m and smoothing with a moving average. */
export function ascentDescent(coords: Coord[]): { ascent: number; descent: number } {
  return ascentDescentOf(smoothedSamples(coords).map((s) => s.ele));
}

/** [distanceKm, elevationM, lon, lat] */
export type ProfilePoint = [number, number, number, number];

export function elevationProfile(coords: Coord[], maxPoints = 250): ProfilePoint[] {
  const samples = smoothedSamples(coords);
  if (samples.length === 0) return [];
  const stride = Math.max(1, Math.ceil(samples.length / maxPoints));
  const out: ProfilePoint[] = [];
  for (let i = 0; i < samples.length; i += stride) {
    const s = samples[i];
    out.push([round(s.d / 1000, 3), round(s.ele, 1), round(s.lon, 6), round(s.lat, 6)]);
  }
  const last = samples[samples.length - 1];
  if ((samples.length - 1) % stride !== 0) {
    out.push([round(last.d / 1000, 3), round(last.ele, 1), round(last.lon, 6), round(last.lat, 6)]);
  }
  return out;
}

export function round(value: number, decimals: number): number {
  const f = 10 ** decimals;
  return Math.round(value * f) / f;
}

/* ---------- local projection + spatial grid ---------- */

interface XY {
  x: number;
  y: number;
}

function projector(origin: { lon: number; lat: number }) {
  const cosLat = Math.cos(toRad(origin.lat));
  return (p: { lon: number; lat: number }): XY => ({
    x: toRad(p.lon - origin.lon) * cosLat * EARTH_RADIUS_M,
    y: toRad(p.lat - origin.lat) * EARTH_RADIUS_M,
  });
}

class Grid {
  private cells = new Map<string, number[]>();
  constructor(
    private readonly size: number,
    private readonly points: XY[],
  ) {
    points.forEach((p, i) => {
      const key = this.key(Math.floor(p.x / size), Math.floor(p.y / size));
      const list = this.cells.get(key);
      if (list) list.push(i);
      else this.cells.set(key, [i]);
    });
  }
  private key(cx: number, cy: number) {
    return `${cx},${cy}`;
  }
  /** Calls fn for every point index within `radius` (<= grid size) of p; stops when fn returns true. */
  some(p: XY, radius: number, fn: (index: number) => boolean): boolean {
    const cx = Math.floor(p.x / this.size);
    const cy = Math.floor(p.y / this.size);
    const r2 = radius * radius;
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        const list = this.cells.get(this.key(cx + dx, cy + dy));
        if (!list) continue;
        for (const i of list) {
          const q = this.points[i];
          const ddx = q.x - p.x;
          const ddy = q.y - p.y;
          if (ddx * ddx + ddy * ddy <= r2 && fn(i)) return true;
        }
      }
    }
    return false;
  }
}

/**
 * Percentage of the route that runs on roads used more than once.
 * Resample every 10 m; a sample overlaps when another part of the route
 * (more than 100 m away along the route) lies within 15 m.
 * For closed loops the along-route separation wraps around the start/finish.
 */
export function overlapPercent(
  coords: Coord[],
  opts: { stepM?: number; radiusM?: number; minSeparationM?: number } = {},
): number {
  const stepM = opts.stepM ?? 10;
  const radiusM = opts.radiusM ?? 15;
  const minSep = opts.minSeparationM ?? 100;
  const samples = resample(coords, stepM);
  if (samples.length < 2) return 0;
  const total = samples[samples.length - 1].d;
  const closed = haversineM(coords[0], coords[coords.length - 1]) <= 30;
  const project = projector(samples[0]);
  const xy = samples.map(project);
  const grid = new Grid(radiusM, xy);
  let overlapping = 0;
  for (let i = 0; i < samples.length; i++) {
    const hit = grid.some(xy[i], radiusM, (j) => {
      let sep = Math.abs(samples[i].d - samples[j].d);
      if (closed) sep = Math.min(sep, total - sep);
      return sep > minSep;
    });
    if (hit) overlapping++;
  }
  return (overlapping / samples.length) * 100;
}

/** Fraction (0..1) of route a's 10 m samples that lie within radiusM of route b. */
export function sharedFraction(a: Coord[], b: Coord[], radiusM = 20): number {
  const sa = resample(a, 10);
  const sb = resample(b, 10);
  if (sa.length === 0 || sb.length === 0) return 0;
  const project = projector(sa[0]);
  const grid = new Grid(radiusM, sb.map(project));
  let near = 0;
  for (const p of sa) {
    if (grid.some(project(p), radiusM, () => true)) near++;
  }
  return near / sa.length;
}

/** Two routes are the same when > 70% of either one's points are within 20 m of the other. */
export function isDuplicate(a: Coord[], b: Coord[], threshold = 0.7, radiusM = 20): boolean {
  return sharedFraction(a, b, radiusM) > threshold || sharedFraction(b, a, radiusM) > threshold;
}

/**
 * Stricter "same route" test for routes that must pass the same points (custom mode):
 * the same only when > 90% of each one's points are within 20 m of the other, so a detour
 * that adds a new stretch to the direct route counts as a different route.
 */
export function isSameCustomRoute(a: Coord[], b: Coord[], radiusM = 20): boolean {
  return sharedFraction(a, b, radiusM) > 0.9 && sharedFraction(b, a, radiusM) > 0.9;
}

/** Items must be sorted best-first; later duplicates are dropped so the better one is kept. */
export function dedupe<T>(
  items: T[],
  coordsOf: (item: T) => Coord[],
  same: (a: Coord[], b: Coord[]) => boolean = isDuplicate,
): T[] {
  const kept: T[] = [];
  for (const item of items) {
    if (!kept.some((k) => same(coordsOf(k), coordsOf(item)))) kept.push(item);
  }
  return kept;
}

/* ---------- directions ---------- */

export function bearingDeg(from: Coord, to: Coord): number {
  const lat1 = toRad(from[1]);
  const lat2 = toRad(to[1]);
  const dLon = toRad(to[0] - from[0]);
  const y = Math.sin(dLon) * Math.cos(lat2);
  const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLon);
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}

const COMPASS = ['North', 'Northeast', 'East', 'Southeast', 'South', 'Southwest', 'West', 'Northwest'];

export function compassName(bearing: number): string {
  return COMPASS[Math.round((((bearing % 360) + 360) % 360) / 45) % 8];
}

export function centroid(coords: Coord[]): Coord {
  let lon = 0;
  let lat = 0;
  for (const c of coords) {
    lon += c[0];
    lat += c[1];
  }
  return [lon / coords.length, lat / coords.length];
}

export function withinTolerance(actualKm: number, targetKm: number, tolerance = 0.1): boolean {
  return Math.abs(actualKm - targetKm) <= targetKm * tolerance + 1e-9;
}

/* ---------- out & back ---------- */

function elevationAt(coords: Coord[], cum: number[], distM: number): number {
  const eleOf = (c: Coord) => (typeof c[2] === 'number' ? c[2] : 0);
  if (distM <= 0) return eleOf(coords[0]);
  for (let i = 1; i < coords.length; i++) {
    if (cum[i] >= distM) {
      const segLen = cum[i] - cum[i - 1];
      const t = segLen > 0 ? (distM - cum[i - 1]) / segLen : 0;
      return eleOf(coords[i - 1]) + (eleOf(coords[i]) - eleOf(coords[i - 1])) * t;
    }
  }
  return eleOf(coords[coords.length - 1]);
}

export interface OutAndBack {
  out: Coord[];
  full: Coord[];
  turnaround: Coord;
  distanceKm: number;
}

/**
 * Cut the outbound route at exactly halfKm (turf.lineSliceAlong) and join it with its reverse.
 * Returns null when the route is too short (dead end): shorter than 90% of halfKm.
 */
export function buildOutAndBack(route: Coord[], halfKm: number): OutAndBack | null {
  if (route.length < 2) return null;
  const routeKm = lengthM(route) / 1000;
  if (routeKm < halfKm * 0.9) return null;
  let out: Coord[];
  if (routeKm <= halfKm) {
    out = route.map((c) => [...c]);
  } else {
    const sliced = lineSliceAlong(lineString(route), 0, halfKm, { units: 'kilometers' });
    const cum = cumulativeDistances(route);
    const slicedCum = cumulativeDistances(sliced.geometry.coordinates);
    // Interpolated endpoints from turf have no elevation: fill it from the original line.
    out = sliced.geometry.coordinates.map((c, i) =>
      typeof c[2] === 'number' ? [...c] : [c[0], c[1], elevationAt(route, cum, slicedCum[i])],
    );
  }
  const back = out.slice(0, -1).reverse();
  const full = [...out, ...back];
  return { out, full, turnaround: out[out.length - 1], distanceKm: (lengthM(out) * 2) / 1000 };
}
