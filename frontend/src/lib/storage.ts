import type { Favorite, Home, Mode } from '../types';
import { DEFAULT_PACE, parsePace } from './pace';

const KEYS = {
  home: 'run-planner:home',
  pace: 'run-planner:pace',
  favorites: 'run-planner:favorites',
  onboarded: 'run-planner:onboarded',
} as const;

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch (err) {
    if (err instanceof DOMException && err.name === 'QuotaExceededError') {
      throw new Error('Browser storage is full. Delete some favorites and try again.');
    }
    throw new Error('Could not save to browser storage.');
  }
}

export function loadHome(): Home | null {
  try {
    const raw = read(KEYS.home);
    if (!raw) return null;
    const v = JSON.parse(raw) as Home;
    if (typeof v.lat === 'number' && typeof v.lon === 'number' && Math.abs(v.lat) <= 90 && Math.abs(v.lon) <= 180) {
      return { lat: v.lat, lon: v.lon };
    }
  } catch {
    /* ignore corrupt value */
  }
  return null;
}

export function saveHome(home: Home): void {
  write(KEYS.home, JSON.stringify(home));
}

export function clearHome(): void {
  try {
    localStorage.removeItem(KEYS.home);
  } catch {
    /* nothing stored to remove */
  }
}

export function loadPace(): string {
  const raw = read(KEYS.pace);
  return raw && parsePace(raw) !== null ? raw : DEFAULT_PACE;
}

export function savePace(pace: string): void {
  write(KEYS.pace, pace);
}

export function isOnboarded(): boolean {
  return read(KEYS.onboarded) === '1';
}

export function setOnboarded(): void {
  try {
    write(KEYS.onboarded, '1');
  } catch {
    /* not critical */
  }
}

const MODES: Mode[] = ['shortLoops', 'explore', 'outAndBack', 'custom'];

function isPosition(v: unknown): v is number[] {
  return Array.isArray(v) && v.length >= 2 && v.every((n) => typeof n === 'number' && Number.isFinite(n));
}

/** Validates one favorite from storage or an imported file. */
export function parseFavorite(v: unknown): Favorite | null {
  if (!v || typeof v !== 'object') return null;
  const f = v as Record<string, unknown>;
  const geo = f.geojson as Favorite['geojson'] | undefined;
  if (
    typeof f.id !== 'string' ||
    typeof f.name !== 'string' ||
    !MODES.includes(f.mode as Mode) ||
    typeof f.distanceKm !== 'number' ||
    typeof f.ascent !== 'number' ||
    typeof f.descent !== 'number' ||
    typeof f.date !== 'string' ||
    !geo ||
    geo.type !== 'Feature' ||
    geo.geometry?.type !== 'LineString' ||
    !Array.isArray(geo.geometry.coordinates) ||
    geo.geometry.coordinates.length < 2 ||
    !geo.geometry.coordinates.every(isPosition)
  ) {
    return null;
  }
  return {
    id: f.id,
    routeId: typeof f.routeId === 'string' ? f.routeId : undefined,
    name: f.name.slice(0, 80),
    mode: f.mode as Mode,
    geojson: { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: geo.geometry.coordinates } },
    distanceKm: f.distanceKm,
    ascent: f.ascent,
    descent: f.descent,
    date: f.date,
    modeInfo: typeof f.modeInfo === 'string' ? f.modeInfo : '',
    turnaround: isPosition(f.turnaround) ? [f.turnaround[0], f.turnaround[1]] : undefined,
  };
}

export function loadFavorites(): Favorite[] {
  try {
    const raw = read(KEYS.favorites);
    if (!raw) return [];
    const list = JSON.parse(raw);
    if (!Array.isArray(list)) return [];
    return list.map(parseFavorite).filter((f): f is Favorite => f !== null);
  } catch {
    return [];
  }
}

export function saveFavorites(favorites: Favorite[]): void {
  write(KEYS.favorites, JSON.stringify(favorites));
}

export function favoritesToJson(favorites: Favorite[]): string {
  return JSON.stringify({ app: 'run-planner', version: 1, exportedAt: new Date().toISOString(), favorites }, null, 2);
}

/** Accepts an export file ({ favorites: [...] }) or a bare array. Throws with a readable message. */
export function favoritesFromJson(text: string): Favorite[] {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('This file is not valid JSON.');
  }
  const list = Array.isArray(data) ? data : (data as { favorites?: unknown })?.favorites;
  if (!Array.isArray(list)) throw new Error('No favorites found in this file.');
  const parsed = list.map(parseFavorite).filter((f): f is Favorite => f !== null);
  if (parsed.length === 0) throw new Error('No valid favorites found in this file.');
  return parsed;
}

/** Adds imported favorites; ones whose id already exists are skipped. */
export function mergeFavorites(existing: Favorite[], incoming: Favorite[]): { merged: Favorite[]; added: number } {
  const ids = new Set(existing.map((f) => f.id));
  const fresh = incoming.filter((f) => !ids.has(f.id));
  return { merged: [...existing, ...fresh], added: fresh.length };
}

export function newId(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function todayStamp(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** run-planner-3.0km-YYYY-MM-DD.png */
export function pngFileName(distanceKm: number, date = new Date()): string {
  return `run-planner-${distanceKm.toFixed(1)}km-${todayStamp(date)}.png`;
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
