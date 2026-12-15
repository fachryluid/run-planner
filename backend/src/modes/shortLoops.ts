import { ascentDescent, withinTolerance } from '../geo.js';
import type { Candidate, ModeContext } from '../types.js';
import { collectRoundTrips, type RoundTripSeed } from './roundTrip.js';

export const MIN_LOOP_KM = 0.5;
export const MAX_LOOP_KM = 1;
const SEEDS_PER_SIZE = 3;

/** Loop sizes (km) between 0.5 and 1 km that divide the target evenly. */
export function loopSizes(targetKm: number): number[] {
  const laps = new Set<number>([Math.ceil(targetKm / MAX_LOOP_KM), Math.ceil(targetKm / 0.7)]);
  return [...laps].map((n) => targetKm / Math.max(1, n));
}

/** Number of laps for a loop so that laps × loop is closest to the target. */
export function lapsFor(loopKm: number, targetKm: number): number {
  return Math.max(1, Math.round(targetKm / loopKm));
}

/** A loop is usable when it is ~0.5–1 km (10% slack) and some whole number of laps hits the target ±10%. */
export function acceptLoop(loopKm: number, targetKm: number): boolean {
  if (loopKm < MIN_LOOP_KM * 0.9 || loopKm > MAX_LOOP_KM * 1.1) return false;
  return withinTolerance(loopKm * lapsFor(loopKm, targetKm), targetKm);
}

/** A 0.5–1 km loop repeated N times: ORS round_trip, points 3, several seeds. */
export async function shortLoops(ctx: ModeContext): Promise<Candidate[]> {
  const seeds: RoundTripSeed[] = [];
  loopSizes(ctx.targetKm).forEach((loopKm, sizeIndex) => {
    for (let i = 0; i < SEEDS_PER_SIZE; i++) {
      seeds.push({ length: loopKm * 1000, points: 3, seed: (ctx.round * 2 + sizeIndex) * SEEDS_PER_SIZE + i, desiredM: loopKm * 1000 });
    }
  });
  const results = await collectRoundTrips(ctx, seeds, (actualM) => acceptLoop(actualM / 1000, ctx.targetKm), 5);
  return results.map(({ route, actualM }) => {
    const loopKm = actualM / 1000;
    const laps = lapsFor(loopKm, ctx.targetKm);
    const { ascent, descent } = ascentDescent(route.coordinates);
    return {
      coords: route.coordinates,
      distanceKm: loopKm * laps,
      ascent: ascent * laps,
      descent: descent * laps,
      laps,
      loopKm,
    };
  });
}
