import { destination } from '@turf/destination';
import { ascentDescent, buildOutAndBack, withinTolerance } from '../geo.js';
import { OrsError } from '../ors.js';
import type { Candidate, ModeContext } from '../types.js';

export const BEARINGS = [0, 45, 90, 135, 180, 225, 270, 315];
/** Typical ratio of walking distance to straight-line distance. */
export const DETOUR_FACTOR = 1.3;

/** Destination point for a bearing: straight-line distance (target/2)/1.3. */
export function turnaroundGuess(
  start: [number, number],
  targetKm: number,
  bearing: number,
  factor = DETOUR_FACTOR,
): [number, number] {
  const point = destination(start, targetKm / 2 / factor, bearing, { units: 'kilometers' });
  const [lon, lat] = point.geometry.coordinates;
  return [lon, lat];
}

/**
 * Bearings and straight-line factor for a "Generate more" round: odd rounds turn the 8 bearings
 * by 22.5°, and later rounds aim a bit nearer or farther so other roads are reached.
 */
export function roundPlan(round: number): { bearings: number[]; factor: number } {
  const offset = (round % 2) * 22.5;
  const factors = [DETOUR_FACTOR, DETOUR_FACTOR * 1.2, DETOUR_FACTOR * 0.85];
  return { bearings: BEARINGS.map((b) => b + offset), factor: factors[Math.floor(round / 2) % factors.length] };
}

/** Go out target/2 along a real route, then come back the same way. */
export async function outAndBack(ctx: ModeContext): Promise<Candidate[]> {
  const halfKm = ctx.targetKm / 2;
  const { bearings, factor } = roundPlan(ctx.round);
  const results = await Promise.all(
    bearings.map(async (bearing) => {
      try {
        const route = await ctx.client.directions({
          coordinates: [ctx.start, turnaroundGuess(ctx.start, ctx.targetKm, bearing, factor)],
          quiet: ctx.quiet,
          radiuses: [350, 1000],
        });
        return buildOutAndBack(route.coordinates, halfKm);
      } catch (err) {
        if (err instanceof OrsError && err.kind === 'no_route') return null;
        throw err;
      }
    }),
  );
  const candidates: Candidate[] = [];
  for (const r of results) {
    if (!r || !withinTolerance(r.distanceKm, ctx.targetKm)) continue;
    const { ascent, descent } = ascentDescent(r.full);
    candidates.push({ coords: r.full, distanceKm: r.distanceKm, ascent, descent, turnaround: r.turnaround });
  }
  return candidates;
}
