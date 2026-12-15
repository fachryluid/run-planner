import type { SearchParams } from './types.js';

/** In-memory cache with TTL and a size cap (oldest entries evicted first). */
export class TtlCache<V> {
  private store = new Map<string, { value: V; expires: number }>();
  constructor(
    private readonly ttlMs: number,
    private readonly maxEntries = 500,
    private readonly now: () => number = Date.now,
  ) {}

  get(key: string): V | undefined {
    const hit = this.store.get(key);
    if (!hit) return undefined;
    if (hit.expires <= this.now()) {
      this.store.delete(key);
      return undefined;
    }
    return hit.value;
  }

  set(key: string, value: V): void {
    this.store.delete(key);
    this.store.set(key, { value, expires: this.now() + this.ttlMs });
    while (this.store.size > this.maxEntries) {
      const oldest = this.store.keys().next().value;
      if (oldest === undefined) break;
      this.store.delete(oldest);
    }
  }

  get size(): number {
    return this.store.size;
  }
}

/** Start rounded to 4 decimals (~11 m) so nearby searches share results. */
export function roundStart(start: [number, number]): [number, number] {
  return [Math.round(start[0] * 1e4) / 1e4, Math.round(start[1] * 1e4) / 1e4];
}

export function cacheKey(params: SearchParams): string {
  const [lon, lat] = roundStart(params.start);
  const p = params.preferences;
  const points = (params.waypoints ?? []).map((w) => roundStart(w).map((v) => v.toFixed(4)).join(',')).join(';');
  return [
    params.mode,
    `${lon.toFixed(4)},${lat.toFixed(4)}`,
    ...(points ? [points] : []),
    params.targetKm === null ? 'any' : params.targetKm.toFixed(2),
    ...(params.round > 0 ? [`r${params.round}`] : []),
    p.avoidBusyRoads ? 'quiet' : 'any',
    p.preferFlat ? 'flat' : 'hilly',
  ].join('|');
}
