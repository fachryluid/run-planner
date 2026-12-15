/**
 * TEST TOOL ONLY — not part of the app or the Docker image.
 * Runs the real backend app with a fake ORS client built from the fixtures, so the
 * frontend (cards, chart, favorites, PNG export) can be checked without an ORS key:
 *   npx tsx test/uiTestServer.ts   → http://localhost:8081
 * The routes it returns are the fixture shapes moved to the home point, not real streets.
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { serve } from '@hono/node-server';
import { createApp } from '../src/app.js';
import { bearingDeg, lengthM } from '../src/geo.js';
import { fakeClient, fixtureRoute, moveTo, rotateRoute, scaleRoute } from './helpers.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const loop = fixtureRoute('ors-round-trip-3km.json').coordinates;
const ab = fixtureRoute('ors-directions-2200m.json').coordinates;
const abBearing = bearingDeg(ab[0], ab[ab.length - 1]);

const client = fakeClient((req) => {
  const start = req.coordinates[0];
  if (req.roundTrip) {
    const shaped = rotateRoute(loop, req.roundTrip.seed * 67);
    const coords = scaleRoute(moveTo(shaped, start), req.roundTrip.length * 1.04);
    return { coordinates: coords, distance: lengthM(coords) };
  }
  const dest = req.coordinates[1];
  const turned = rotateRoute(moveTo(ab, start), bearingDeg(start, dest) - abBearing);
  return { coordinates: turned, distance: lengthM(turned) };
});

const app = createApp({
  getApiKey: () => 'fake-key-for-ui-tests',
  createClient: () => client,
  staticDir: path.resolve(here, '../../frontend/dist'),
});

serve({ fetch: app.fetch, port: 8081 }, (info) => console.log(`UI test server on http://localhost:${info.port}`));
