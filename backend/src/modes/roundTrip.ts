import { lengthM } from '../geo.js';
import { OrsError, type OrsRoute } from '../ors.js';
import type { ModeContext } from '../types.js';

export interface RoundTripSeed {
  /** requested length in meters */
  length: number;
  points: number;
  seed: number;
  /** the length (m) this candidate should end up with */
  desiredM: number;
}

export interface RoundTripResult {
  seed: RoundTripSeed;
  route: OrsRoute;
  /** measured length of the returned geometry, meters */
  actualM: number;
  /** number of ORS requests used for this candidate */
  attempts: number;
}

/** Next requested length when a round trip came back too long/short: length × target / result. */
export function correctedLength(requestedM: number, desiredM: number, actualM: number): number {
  return (requestedM * desiredM) / actualM;
}

interface State extends RoundTripResult {
  done: boolean;
}

/**
 * Requests one ORS round trip per seed (in parallel), then re-requests out-of-tolerance
 * candidates with a corrected length (length × target / result), at most `maxRetries` times.
 * Only as many candidates as still needed are corrected, to save quota.
 * Returns every candidate that `accept` approves.
 */
export async function collectRoundTrips(
  ctx: ModeContext,
  seeds: RoundTripSeed[],
  accept: (actualM: number, seed: RoundTripSeed) => boolean,
  needed: number,
  maxRetries = 2,
): Promise<RoundTripResult[]> {
  const request = (length: number, seed: RoundTripSeed) =>
    ctx.client.directions({
      coordinates: [ctx.start],
      roundTrip: { length, points: seed.points, seed: seed.seed },
      quiet: ctx.quiet,
    });

  const settled = await Promise.all(
    seeds.map(async (seed): Promise<State | null> => {
      try {
        const route = await request(seed.length, seed);
        return { seed, route, actualM: lengthM(route.coordinates), attempts: 1, done: false };
      } catch (err) {
        if (err instanceof OrsError && err.kind === 'no_route') return null;
        throw err;
      }
    }),
  );
  const states = settled.filter((s): s is State => s !== null);
  const isAccepted = (s: State) => s.actualM > 0 && accept(s.actualM, s.seed);

  for (let round = 0; round < maxRetries; round++) {
    const valid = states.filter(isAccepted).length;
    if (valid >= needed) break;
    const toFix = states
      .filter((s) => !s.done && !isAccepted(s) && s.actualM > 0)
      .sort(
        (a, b) =>
          Math.abs(Math.log(a.actualM / a.seed.desiredM)) - Math.abs(Math.log(b.actualM / b.seed.desiredM)),
      )
      .slice(0, needed - valid);
    if (toFix.length === 0) break;
    await Promise.all(
      toFix.map(async (s) => {
        const length = correctedLength(s.seed.length, s.seed.desiredM, s.actualM);
        try {
          const route = await request(length, s.seed);
          s.seed = { ...s.seed, length };
          s.route = route;
          s.actualM = lengthM(route.coordinates);
          s.attempts++;
        } catch (err) {
          if (err instanceof OrsError && err.kind === 'no_route') {
            s.done = true;
            return;
          }
          throw err;
        }
      }),
    );
  }

  return states.filter(isAccepted).map(({ done: _done, ...rest }) => rest);
}
