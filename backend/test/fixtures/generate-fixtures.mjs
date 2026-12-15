// Regenerates the ORS-format fixture files used by the unit tests:
//   node test/fixtures/generate-fixtures.mjs
// The responses mirror the shape of POST /v2/directions/foot-walking/geojson
// (FeatureCollection → Feature with LineString [lon, lat, ele], summary, ascent/descent, way_points).
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const R = 6371008.8;
const START = [106.8272, -6.1754];

/** Walks from `from` by (eastM, northM). */
function offset([lon, lat], eastM, northM) {
  const dLat = (northM / R) * (180 / Math.PI);
  const dLon = (eastM / (R * Math.cos((lat * Math.PI) / 180))) * (180 / Math.PI);
  return [lon + dLon, lat + dLat];
}

/** Builds a polyline from legs [[eastM, northM], ...], one vertex every ~25 m. */
function path(start, legs) {
  const pts = [start];
  let cur = start;
  for (const [e, n] of legs) {
    const len = Math.hypot(e, n);
    const steps = Math.max(1, Math.round(len / 25));
    for (let i = 1; i <= steps; i++) pts.push(offset(cur, (e * i) / steps, (n * i) / steps));
    cur = pts[pts.length - 1];
  }
  return pts;
}

function withElevation(pts, fn) {
  let d = 0;
  return pts.map((p, i) => {
    if (i > 0) {
      const a = pts[i - 1];
      const dy = ((p[1] - a[1]) * Math.PI * R) / 180;
      const dx = ((p[0] - a[0]) * Math.PI * R * Math.cos((p[1] * Math.PI) / 180)) / 180;
      d += Math.hypot(dx, dy);
    }
    return [Number(p[0].toFixed(6)), Number(p[1].toFixed(6)), Number(fn(d).toFixed(1))];
  });
}

function orsResponse(coords, distance, request) {
  const lons = coords.map((c) => c[0]);
  const lats = coords.map((c) => c[1]);
  const eles = coords.map((c) => c[2]);
  let ascent = 0;
  let descent = 0;
  for (let i = 1; i < eles.length; i++) {
    const d = eles[i] - eles[i - 1];
    if (d > 0) ascent += d;
    else descent -= d;
  }
  const bbox = [Math.min(...lons), Math.min(...lats), Math.min(...eles), Math.max(...lons), Math.max(...lats), Math.max(...eles)];
  return {
    type: 'FeatureCollection',
    bbox,
    features: [
      {
        bbox,
        type: 'Feature',
        properties: {
          ascent: Math.round(ascent * 10) / 10,
          descent: Math.round(descent * 10) / 10,
          segments: [{ distance, duration: distance / 1.389, ascent, descent }],
          summary: { distance, duration: Math.round((distance / 1.389) * 10) / 10 },
          way_points: [0, coords.length - 1],
        },
        geometry: { coordinates: coords, type: 'LineString' },
      },
    ],
    metadata: {
      attribution: 'openrouteservice.org | OpenStreetMap contributors',
      service: 'routing',
      timestamp: 1765756800000,
      query: { ...request, profile: 'foot-walking', profileName: 'foot-walking', format: 'geojson' },
      engine: { version: '9.0.0', build_date: '2025-01-01T00:00:00Z', graph_date: '2025-01-01T00:00:00Z' },
    },
  };
}

function write(name, json) {
  writeFileSync(join(here, name), JSON.stringify(json, null, 2) + '\n');
}

// 1) Round trip: a 900 m × 600 m block (3.0 km) with a rolling hill.
const loop = withElevation(
  path(START, [
    [0, 600],
    [900, 0],
    [0, -600],
    [-900, 0],
  ]),
  (d) => 12 + 8 * Math.sin((d / 3000) * 2 * Math.PI),
);
write(
  'ors-round-trip-3km.json',
  orsResponse(loop, 3000, {
    coordinates: [START],
    elevation: true,
    options: { round_trip: { length: 3000, points: 4, seed: 1 } },
  }),
);

// 2) Round trip "lollipop": 500 m stem north, 500 m × 500 m loop, 500 m back the same stem (3.0 km, ~1/3 repeated).
const lollipop = withElevation(
  path(START, [
    [0, 500],
    [500, 0],
    [0, 500],
    [-500, 0],
    [0, -500],
    [0, -500],
  ]),
  (d) => 20 + d / 300,
);
write(
  'ors-round-trip-lollipop.json',
  orsResponse(lollipop, 3000, {
    coordinates: [START],
    elevation: true,
    options: { round_trip: { length: 3000, points: 3, seed: 2 } },
  }),
);

// 3) A → B route (2.2 km): 1.2 km north, then 1.0 km east, climbing steadily.
const ab = withElevation(
  path(START, [
    [0, 1200],
    [1000, 0],
  ]),
  (d) => 5 + d * 0.01,
);
write(
  'ors-directions-2200m.json',
  orsResponse(ab, 2200, { coordinates: [START, ab[ab.length - 1].slice(0, 2)], elevation: true }),
);

// 4) Error body ORS returns (HTTP 404) when no road is near a coordinate.
write('ors-error-2010.json', {
  error: {
    code: 2010,
    message: 'Could not find routable point within a radius of 350.0 meters of specified coordinate 0: 106.8000000 -6.1000000.',
  },
  info: { engine: { version: '9.0.0', build_date: '2025-01-01T00:00:00Z' }, timestamp: 1765756800000 },
});
