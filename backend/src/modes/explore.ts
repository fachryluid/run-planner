import { ascentDescent, overlapPercent, withinTolerance } from '../geo.js';
import type { Candidate, ModeContext } from '../types.js';
import { collectRoundTrips, type RoundTripSeed } from './roundTrip.js';

const SEEDS = 5;

/** One big loop of the target length: ORS round_trip, points 3–5, seed 0..N, sorted by overlap later. */
export async function explore(ctx: ModeContext): Promise<Candidate[]> {
  const targetM = ctx.targetKm * 1000;
  const seeds: RoundTripSeed[] = Array.from({ length: SEEDS }, (_, i) => ({
    length: targetM,
    points: 3 + ((i + ctx.round) % 3),
    // "Generate more" uses the next block of seeds.
    seed: ctx.round * SEEDS + i,
    desiredM: targetM,
  }));
  const results = await collectRoundTrips(
    ctx,
    seeds,
    (actualM) => withinTolerance(actualM / 1000, ctx.targetKm),
    SEEDS,
  );
  return results.map(({ route, actualM }) => {
    const { ascent, descent } = ascentDescent(route.coordinates);
    return {
      coords: route.coordinates,
      distanceKm: actualM / 1000,
      ascent,
      descent,
      overlapPct: overlapPercent(route.coordinates),
    };
  });
}
