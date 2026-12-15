import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Coord } from '../src/geo.js';
import { lengthM } from '../src/geo.js';
import { parseOrsResponse, type DirectionsRequest, type OrsClient, type OrsRoute } from '../src/ors.js';

const here = dirname(fileURLToPath(import.meta.url));

export function fixture(name: string): unknown {
  return JSON.parse(readFileSync(join(here, 'fixtures', name), 'utf8'));
}

export function fixtureRoute(name: string): OrsRoute {
  return parseOrsResponse(fixture(name));
}

/** Scales a route around its first point so its length becomes `targetM`. */
export function scaleRoute(coords: Coord[], targetM: number): Coord[] {
  const factor = targetM / lengthM(coords);
  const [lon0, lat0] = coords[0];
  return coords.map((c) => [lon0 + (c[0] - lon0) * factor, lat0 + (c[1] - lat0) * factor, c[2]]);
}

/** Rotates a route around its first point (degrees clockwise, small-area approximation). */
export function rotateRoute(coords: Coord[], degrees: number): Coord[] {
  const [lon0, lat0] = coords[0];
  const k = Math.cos((lat0 * Math.PI) / 180);
  const a = (-degrees * Math.PI) / 180;
  return coords.map((c) => {
    const x = (c[0] - lon0) * k;
    const y = c[1] - lat0;
    return [lon0 + (x * Math.cos(a) - y * Math.sin(a)) / k, lat0 + x * Math.sin(a) + y * Math.cos(a), c[2]];
  });
}

/** Moves a route so it starts at `start`. */
export function moveTo(coords: Coord[], start: Coord): Coord[] {
  const dLon = start[0] - coords[0][0];
  const dLat = start[1] - coords[0][1];
  return coords.map((c) => [c[0] + dLon, c[1] + dLat, c[2]]);
}

/**
 * Fake ORS client backed by the fixtures. `respond` decides what to return for each request.
 * Records every request it receives.
 */
export function fakeClient(respond: (req: DirectionsRequest, call: number) => OrsRoute | Promise<OrsRoute>) {
  const requests: DirectionsRequest[] = [];
  const client: OrsClient & { requests: DirectionsRequest[] } = {
    requests,
    get requestCount() {
      return requests.length;
    },
    async directions(req) {
      requests.push(req);
      return respond(req, requests.length);
    },
  };
  return client;
}
