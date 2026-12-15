import type { Coord } from './geo.js';

export const ORS_DIRECTIONS_URL = 'https://api.heigit.org/openrouteservice/v2/directions/foot-walking/geojson';

export type OrsErrorKind = 'auth' | 'quota' | 'no_route' | 'upstream';

export class OrsError extends Error {
  constructor(
    public readonly kind: OrsErrorKind,
    message: string,
  ) {
    super(message);
    this.name = 'OrsError';
  }
}

export const MESSAGES = {
  keyMissing: 'OpenRouteService API key is not set.',
  keyInvalid: 'OpenRouteService API key is invalid.',
  quota: 'OpenRouteService quota exceeded. Please try again later.',
  upstream: 'OpenRouteService is unavailable right now. Please try again later.',
  network: 'Could not reach OpenRouteService. Please try again.',
  noRoute: 'OpenRouteService could not find a route.',
} as const;

export interface RoundTripOptions {
  /** meters */
  length: number;
  points: number;
  seed: number;
}

export interface DirectionsRequest {
  /** [lon, lat] pairs */
  coordinates: Coord[];
  roundTrip?: RoundTripOptions;
  /** Avoid busy roads */
  quiet?: boolean;
  /** Snap radius per coordinate in meters */
  radiuses?: number[];
  /** Ask ORS for up to this many alternative routes (2 coordinates only). */
  alternatives?: number;
}

export interface OrsRoute {
  /** [lon, lat, ele] */
  coordinates: Coord[];
  /** meters, as reported by ORS */
  distance: number;
  /** Other routes ORS returned when alternatives were requested. */
  alternatives?: OrsRoute[];
}

export interface OrsClient {
  directions(request: DirectionsRequest): Promise<OrsRoute>;
  /** Number of HTTP requests made so far (for logging/tests). */
  readonly requestCount: number;
}

export function buildRequestBody(request: DirectionsRequest): Record<string, unknown> {
  const body: Record<string, unknown> = {
    coordinates: request.coordinates.map((c) => [c[0], c[1]]),
    elevation: true,
    instructions: false,
  };
  if (request.radiuses) body.radiuses = request.radiuses;
  const options: Record<string, unknown> = {};
  if (request.roundTrip) {
    options.round_trip = {
      length: Math.round(request.roundTrip.length),
      points: request.roundTrip.points,
      seed: request.roundTrip.seed,
    };
  }
  if (request.quiet) {
    options.profile_params = { weightings: { quiet: 1 } };
  }
  if (request.alternatives && request.alternatives > 1 && request.coordinates.length === 2) {
    body.alternative_routes = { target_count: request.alternatives, weight_factor: 1.6, share_factor: 0.6 };
  }
  if (Object.keys(options).length > 0) body.options = options;
  return body;
}

interface OrsGeoJson {
  features?: Array<{
    geometry?: { type?: string; coordinates?: Coord[] };
    properties?: { summary?: { distance?: number } };
  }>;
}

type OrsFeature = NonNullable<OrsGeoJson['features']>[number];

function routeOf(feature: OrsFeature | undefined): OrsRoute | null {
  const coords = feature?.geometry?.coordinates;
  if (!feature || feature.geometry?.type !== 'LineString' || !Array.isArray(coords) || coords.length < 2) return null;
  return {
    coordinates: coords,
    distance: typeof feature.properties?.summary?.distance === 'number' ? feature.properties.summary.distance : 0,
  };
}

export function parseOrsResponse(json: unknown): OrsRoute {
  const features = (json as OrsGeoJson)?.features ?? [];
  const first = routeOf(features[0]);
  if (!first) throw new OrsError('no_route', MESSAGES.noRoute);
  const alternatives = features.slice(1).map(routeOf).filter((r): r is OrsRoute => r !== null);
  return alternatives.length > 0 ? { ...first, alternatives } : first;
}

/** Maps an ORS HTTP error to a typed error. ORS routing error codes are 2000–2099. */
export function errorFromResponse(status: number, body: unknown): OrsError {
  if (status === 401 || status === 403) return new OrsError('auth', MESSAGES.keyInvalid);
  if (status === 429) return new OrsError('quota', MESSAGES.quota);
  const code = (body as { error?: { code?: number } })?.error?.code;
  if (typeof code === 'number' && code >= 2000 && code < 2100) return new OrsError('no_route', MESSAGES.noRoute);
  if (status === 400 || status === 404) return new OrsError('no_route', MESSAGES.noRoute);
  return new OrsError('upstream', MESSAGES.upstream);
}

/** Small promise limiter so a search never floods ORS (free plan: 40 directions/minute). */
function createLimiter(concurrency: number) {
  let active = 0;
  const queue: Array<() => void> = [];
  const next = () => {
    if (active >= concurrency) return;
    const run = queue.shift();
    if (run) {
      active++;
      run();
    }
  };
  return function limit<T>(task: () => Promise<T>): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      queue.push(() => {
        task()
          .then(resolve, reject)
          .finally(() => {
            active--;
            next();
          });
      });
      next();
    });
  };
}

export interface OrsClientOptions {
  fetchImpl?: typeof fetch;
  url?: string;
  concurrency?: number;
  timeoutMs?: number;
}

export function createOrsClient(apiKey: string, options: OrsClientOptions = {}): OrsClient {
  const fetchImpl = options.fetchImpl ?? fetch;
  const url = options.url ?? ORS_DIRECTIONS_URL;
  const limit = createLimiter(options.concurrency ?? 4);
  const timeoutMs = options.timeoutMs ?? 20000;
  let requestCount = 0;

  return {
    get requestCount() {
      return requestCount;
    },
    directions(request) {
      return limit(async () => {
        requestCount++;
        let response: Response;
        try {
          response = await fetchImpl(url, {
            method: 'POST',
            headers: {
              Authorization: apiKey,
              'Content-Type': 'application/json',
              Accept: 'application/geo+json, application/json',
            },
            body: JSON.stringify(buildRequestBody(request)),
            signal: AbortSignal.timeout(timeoutMs),
          });
        } catch {
          throw new OrsError('upstream', MESSAGES.network);
        }
        let json: unknown = null;
        try {
          json = await response.json();
        } catch {
          json = null;
        }
        if (!response.ok) throw errorFromResponse(response.status, json);
        return parseOrsResponse(json);
      });
    },
  };
}
