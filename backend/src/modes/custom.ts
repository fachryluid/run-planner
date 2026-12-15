import { destination } from '@turf/destination';
import { ascentDescent, bearingDeg, haversineM, lengthM, overlapPercent, withinTolerance, type Coord } from '../geo.js';
import { OrsError, type OrsRoute } from '../ors.js';
import type { Candidate, CustomContext } from '../types.js';
import { DETOUR_FACTOR } from './outAndBack.js';

/** Snap radius (m) for the user's own points. */
const POINT_RADIUS_M = 350;
/** Snap radius (m) for generated detour points, which may land off-road. */
const DETOUR_RADIUS_M = 1000;
/** Legs that get a detour (longest first) and positions along a leg per "Generate more" round. */
const DETOUR_LEGS = 2;
const POSITIONS = [0.5, 0.3, 0.7, 0.4, 0.6];
const MAX_CORRECTIONS = 2;
const WANTED = 5;

/**
 * Perpendicular offset h (km) of a point at fraction t along a straight leg of length d (km)
 * so that the bent path A→P→B is `extra` km longer than the leg.
 */
export function detourOffsetKm(d: number, t: number, extra: number): number {
  const goal = d + Math.max(0, extra);
  const pathLen = (h: number) => Math.hypot(t * d, h) + Math.hypot((1 - t) * d, h);
  let lo = 0;
  let hi = goal;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (pathLen(mid) < goal) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

/** A detour point next to leg A→B: at fraction t along it, `offsetKm` to the right (side 1) or left (side -1). */
export function detourPoint(a: Coord, b: Coord, t: number, side: 1 | -1, offsetKm: number, fallbackBearing: number): [number, number] {
  const along: [number, number] = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  // A leg that starts and ends at the same place has no direction: use the fallback bearing.
  const legBearing = haversineM(a, b) < 30 ? fallbackBearing : bearingDeg(a, b) + 90;
  const bearing = legBearing + (side === 1 ? 0 : 180);
  const p = destination(along, offsetKm, bearing, { units: 'kilometers' }).geometry.coordinates;
  return [p[0], p[1]];
}

function toCandidate(route: OrsRoute, detour: boolean): Candidate {
  const { ascent, descent } = ascentDescent(route.coordinates);
  return {
    coords: route.coordinates,
    distanceKm: lengthM(route.coordinates) / 1000,
    ascent,
    descent,
    overlapPct: overlapPercent(route.coordinates),
    ...(detour ? { detour: true } : {}),
  };
}

interface DetourState {
  leg: number;
  t: number;
  side: 1 | -1;
  extraKm: number;
  route: OrsRoute | null;
  km: number;
  done: boolean;
}

/**
 * Route through the user's points (start, stops…, finish). Without a target distance this is the
 * route itself plus ORS alternatives; with a target (or on "Generate more") one detour point is added
 * to a leg so the route gets longer, corrected up to twice like the round trips.
 */
export async function custom(ctx: CustomContext): Promise<Candidate[]> {
  const points = ctx.waypoints;
  const radiuses = (n: number, detourAt = -1) =>
    Array.from({ length: n }, (_, i) => (i === detourAt ? DETOUR_RADIUS_M : POINT_RADIUS_M));

  const base = await ctx.client.directions({
    coordinates: points,
    quiet: ctx.quiet,
    radiuses: radiuses(points.length),
    alternatives: ctx.round === 0 && points.length === 2 ? 3 : undefined,
  });
  const baseKm = lengthM(base.coordinates) / 1000;
  // "Generate more" without a target: progressively longer variations of the same trip.
  const desiredKm = ctx.targetKm ?? (ctx.round > 0 ? baseKm * (1 + 0.25 * ctx.round) : null);

  const candidates: Candidate[] = [];
  if (ctx.round === 0) {
    for (const r of [base, ...(base.alternatives ?? [])]) {
      const km = lengthM(r.coordinates) / 1000;
      // The direct route is kept when it fits the target, or when it is already longer (it cannot be shortened).
      if (desiredKm === null || withinTolerance(km, desiredKm) || km > desiredKm) candidates.push(toCandidate(r, false));
    }
  }
  if (desiredKm === null || baseKm >= desiredKm * 0.9) return candidates;

  const legs = points
    .slice(0, -1)
    .map((p, i) => ({ i, d: haversineM(p, points[i + 1]) / 1000 }))
    .sort((a, b) => b.d - a.d)
    .slice(0, DETOUR_LEGS);
  const t = POSITIONS[ctx.round % POSITIONS.length];
  const neededExtra = (desiredKm - baseKm) / DETOUR_FACTOR;
  const states: DetourState[] = legs.flatMap(({ i }) =>
    ([1, -1] as const).map((side) => ({ leg: i, t, side, extraKm: neededExtra, route: null, km: 0, done: false })),
  );

  const request = async (s: DetourState) => {
    const a = points[s.leg];
    const b = points[s.leg + 1];
    const d = haversineM(a, b) / 1000;
    const offset = detourOffsetKm(d, s.t, s.extraKm);
    const via = detourPoint(a, b, s.t, s.side, offset, ctx.round * 45 + s.leg * 90);
    const coordinates = [...points.slice(0, s.leg + 1), via, ...points.slice(s.leg + 1)];
    try {
      const route = await ctx.client.directions({
        coordinates,
        quiet: ctx.quiet,
        radiuses: radiuses(coordinates.length, s.leg + 1),
      });
      s.route = route;
      s.km = lengthM(route.coordinates) / 1000;
    } catch (err) {
      if (err instanceof OrsError && err.kind === 'no_route') {
        s.done = true;
        return;
      }
      throw err;
    }
  };
  const accepted = (s: DetourState) => s.route !== null && withinTolerance(s.km, desiredKm);

  await Promise.all(states.map(request));
  for (let attempt = 0; attempt < MAX_CORRECTIONS; attempt++) {
    const have = candidates.length + states.filter(accepted).length;
    if (have >= WANTED) break;
    const toFix = states
      .filter((s) => !s.done && s.route && !accepted(s) && s.km > baseKm)
      .sort((a, b) => Math.abs(a.km - desiredKm) - Math.abs(b.km - desiredKm))
      .slice(0, WANTED - have);
    if (toFix.length === 0) break;
    await Promise.all(
      toFix.map((s) => {
        // Scale the extra distance by how far off the last try was.
        const ratio = (desiredKm - baseKm) / (s.km - baseKm);
        s.extraKm = s.extraKm * Math.min(3, Math.max(0.3, ratio));
        return request(s);
      }),
    );
  }

  for (const s of states) if (accepted(s) && s.route) candidates.push(toCandidate(s.route, true));
  return candidates;
}
