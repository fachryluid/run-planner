import { randomUUID } from 'node:crypto';
import { bearingDeg, centroid, compassName, dedupe, elevationProfile, haversineM, isDuplicate, isSameCustomRoute, round, type Coord } from './geo.js';
import { custom } from './modes/custom.js';
import { explore } from './modes/explore.js';
import { outAndBack } from './modes/outAndBack.js';
import { shortLoops } from './modes/shortLoops.js';
import type { OrsClient } from './ors.js';
import type { Candidate, LoopMode, Mode, ModeContext, RouteResult, SearchParams } from './types.js';

export const MAX_RESULTS = 5;

export class NoRoutesError extends Error {
  constructor(targetKm: number | null, more = false) {
    super(
      more
        ? 'No more different routes found here. Try another start point or distance.'
        : targetKm === null
          ? 'No route found through these points. Try moving them closer to a road.'
          : `No ${formatKm(targetKm)} km routes found from this point. Try moving the start point to the nearest road.`,
    );
    this.name = 'NoRoutesError';
  }
}

export function formatKm(km: number): string {
  return Number.isInteger(km) ? String(km) : String(round(km, 1));
}

const runners: Record<LoopMode, (ctx: ModeContext) => Promise<Candidate[]>> = {
  shortLoops,
  explore,
  outAndBack,
};

/** Ranks 0..n-1 of values (ascending); equal values share the lowest rank. */
function ranks(values: number[]): number[] {
  const sorted = [...values].sort((a, b) => a - b);
  return values.map((v) => sorted.indexOf(v));
}

/** Best-first ordering per mode and preferences. */
export function sortCandidates(
  candidates: Candidate[],
  mode: Mode,
  targetKm: number | null,
  preferFlat: boolean,
): Candidate[] {
  // Without a target (custom route through points only), shorter is better.
  const closeness = (c: Candidate) => (targetKm === null ? c.distanceKm : Math.abs(c.distanceKm - targetKm));
  const list = [...candidates];
  if (mode === 'explore') {
    if (!preferFlat) return list.sort((a, b) => (a.overlapPct ?? 0) - (b.overlapPct ?? 0) || closeness(a) - closeness(b));
    // Prefer flat in Explore: combine overlap rank and ascent rank.
    const overlapRank = ranks(list.map((c) => round(c.overlapPct ?? 0, 1)));
    const ascentRank = ranks(list.map((c) => Math.round(c.ascent)));
    const score = new Map(list.map((c, i) => [c, overlapRank[i] + ascentRank[i]]));
    return list.sort(
      (a, b) => score.get(a)! - score.get(b)! || (a.overlapPct ?? 0) - (b.overlapPct ?? 0) || a.ascent - b.ascent,
    );
  }
  if (preferFlat) return list.sort((a, b) => a.ascent - b.ascent || closeness(a) - closeness(b));
  return list.sort((a, b) => closeness(a) - closeness(b));
}

/** "2 stops · Back to start" / "Start → Finish" for a custom route. */
export function customInfo(waypoints: [number, number][], detour: boolean): string {
  const backToStart = waypoints.length > 1 && haversineM(waypoints[0], waypoints[waypoints.length - 1]) <= 30;
  const stops = waypoints.length - 2;
  const parts = [
    ...(stops > 0 ? [`${stops} stop${stops === 1 ? '' : 's'}`] : []),
    backToStart ? 'Back to start' : 'Start → Finish',
    ...(detour ? ['with detour'] : []),
  ];
  return parts.join(' · ');
}

export function modeInfo(c: Candidate, mode: Mode, targetKm: number | null, waypoints: [number, number][] = []): string {
  switch (mode) {
    case 'custom':
      return customInfo(waypoints, c.detour === true);
    case 'shortLoops':
      return `${(c.loopKm ?? 0).toFixed(1)} km loop × ${c.laps ?? 1} = ${c.distanceKm.toFixed(1)} km`;
    case 'explore':
      return `Repeated roads: ${Math.round(c.overlapPct ?? 0)}%`;
    case 'outAndBack':
      return `Turnaround at ${(c.distanceKm / 2).toFixed(1)} km`;
    default:
      return targetKm === null ? '' : formatKm(targetKm);
  }
}

function directionOf(c: Candidate, start: Coord): string {
  const ref = c.turnaround ?? centroid(c.coords);
  return compassName(bearingDeg(start, ref));
}

const roundCoord = (c: Coord): Coord =>
  typeof c[2] === 'number' ? [round(c[0], 6), round(c[1], 6), round(c[2], 1)] : [round(c[0], 6), round(c[1], 6)];

export function toResults(sorted: Candidate[], params: SearchParams): RouteResult[] {
  return sorted.slice(0, MAX_RESULTS).map((c, i) => {
    const letter = String.fromCharCode(65 + i);
    return {
      id: randomUUID(),
      name: `Route ${letter} – ${directionOf(c, params.start)}`,
      mode: params.mode,
      distanceKm: round(c.distanceKm, 2),
      ascent: Math.round(c.ascent),
      descent: Math.round(c.descent),
      modeInfo: modeInfo(c, params.mode, params.targetKm, params.waypoints),
      geojson: {
        type: 'Feature',
        properties: {},
        geometry: { type: 'LineString', coordinates: c.coords.map(roundCoord) },
      },
      profile: elevationProfile(c.coords),
      ...(c.laps !== undefined ? { laps: c.laps, loopKm: round(c.loopKm ?? 0, 2) } : {}),
      ...(c.overlapPct !== undefined ? { overlapPct: round(c.overlapPct, 1) } : {}),
      ...(c.turnaround ? { turnaround: [round(c.turnaround[0], 6), round(c.turnaround[1], 6)] as [number, number] } : {}),
    };
  });
}

async function runMode(client: OrsClient, params: SearchParams): Promise<Candidate[]> {
  const quiet = params.preferences.avoidBusyRoads;
  if (params.mode === 'custom') {
    return custom({ client, waypoints: params.waypoints ?? [params.start], targetKm: params.targetKm, quiet, round: params.round });
  }
  if (params.targetKm === null) return [];
  const ctx: ModeContext = { client, start: params.start, targetKm: params.targetKm, quiet, round: params.round };
  return runners[params.mode](ctx);
}

/**
 * Runs one search: mode logic → sort → dedupe → drop routes already shown (`exclude`) → top 5 with names.
 */
export async function planRoutes(client: OrsClient, params: SearchParams): Promise<RouteResult[]> {
  const candidates = await runMode(client, params);
  const sorted = sortCandidates(candidates, params.mode, params.targetKm, params.preferences.preferFlat);
  const same = params.mode === 'custom' ? isSameCustomRoute : isDuplicate;
  const unique = dedupe(sorted, (c) => c.coords, same).filter(
    (c) => !params.exclude.some((shown) => same(shown, c.coords)),
  );
  if (unique.length === 0) throw new NoRoutesError(params.targetKm, params.exclude.length > 0);
  return toResults(unique, params);
}
