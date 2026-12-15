import { simplify } from '@turf/simplify';
import type { Favorite, RouteResult, RouteView } from '../types';
import { newId } from './storage';
import { profileFromCoords } from './profile';

export const ROUTE_COLORS = ['#e11d48', '#2563eb', '#16a34a', '#d97706', '#9333ea'];

export function viewFromResult(r: RouteResult): RouteView {
  return {
    id: r.id,
    name: r.name,
    mode: r.mode,
    distanceKm: r.distanceKm,
    ascent: r.ascent,
    descent: r.descent,
    modeInfo: r.modeInfo,
    coords: r.geojson.geometry.coordinates,
    profile: r.profile,
    turnaround: r.turnaround,
    laps: r.laps,
  };
}

export function viewFromFavorite(f: Favorite): RouteView {
  return {
    id: `fav-${f.id}`,
    name: f.name,
    mode: f.mode,
    distanceKm: f.distanceKm,
    ascent: f.ascent,
    descent: f.descent,
    modeInfo: f.modeInfo,
    coords: f.geojson.geometry.coordinates,
    profile: profileFromCoords(f.geojson.geometry.coordinates),
    turnaround: f.turnaround,
    favoriteId: f.id,
  };
}

/** ~3 m tolerance keeps the shape while cutting most points. */
export function favoriteFromView(view: RouteView, now = new Date()): Favorite {
  const simplified = simplify(
    { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: view.coords.map((c) => [...c]) } },
    { tolerance: 0.00003, highQuality: true, mutate: true },
  );
  return {
    id: newId(),
    routeId: view.id,
    name: view.name,
    mode: view.mode,
    geojson: { type: 'Feature', properties: {}, geometry: simplified.geometry },
    distanceKm: view.distanceKm,
    ascent: view.ascent,
    descent: view.descent,
    date: now.toISOString(),
    modeInfo: view.modeInfo,
    turnaround: view.turnaround,
  };
}

/** True when the route ends where it starts (loops, out & back, custom back to start). */
export function isClosed(coords: number[][]): boolean {
  if (coords.length < 2) return true;
  const a = coords[0];
  const b = coords[coords.length - 1];
  const dLat = ((b[1] - a[1]) * Math.PI) / 180;
  const dLon = ((b[0] - a[0]) * Math.PI) / 180;
  const x = dLon * Math.cos(((a[1] + b[1]) * Math.PI) / 360);
  return Math.hypot(x, dLat) * 6371000 <= 30;
}

/** "A", "B", … "Z", "AA", "AB", … */
export function routeLetter(index: number): string {
  let n = index;
  let s = '';
  do {
    s = String.fromCharCode(65 + (n % 26)) + s;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return s;
}

/** Gives a route the letter of its place in the list ("Route A – East" → "Route F – East"). */
export function renameForIndex(name: string, index: number): string {
  return name.replace(/^Route [A-Z]+/, `Route ${routeLetter(index)}`);
}

/** A light 2D copy of a route (~10 m tolerance) to tell the server which routes are already shown. */
export function excludeLine(coords: number[][]): [number, number][] {
  const simplified = simplify(
    { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: coords.map((c) => [c[0], c[1]]) } },
    { tolerance: 0.0001, highQuality: false, mutate: true },
  );
  return simplified.geometry.coordinates.slice(0, 2000).map((c) => [round6(c[0]), round6(c[1])]);
}

const round6 = (v: number) => Math.round(v * 1e6) / 1e6;
