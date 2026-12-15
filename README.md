# run-planner

A free, no-login website that suggests running routes for a target distance, from home or any point you pick, and shows them on a map.

- **Start** and **Finish** fields: tap one and choose **Home**, **My location** or **Pick on map**. Choosing Home before it is set asks you to tap the map once; it is saved in the browser and only moves through **Settings** (move, use my location, remove) or **Save this start as home**, so a stray tap never moves it.
- **Finish is optional**: left empty (**Back to start**), you get a **loop of your distance** (quick buttons 2 / 3 / 5 / 7 km) in one of the modes below. Set a finish or **add stops on the way** (up to 8, in order) and the route goes **through your points** instead; optionally **stretch to a target distance**: if the route through your points is shorter, a detour is added.
- On the map, the **locate button** centers the map on where you are (blue dot) without changing the plan, and **Settings** holds the home controls, the intro and About.
- Loop modes:
  - **Short Loops**: a 0.5–1 km loop near the start, repeated N times ("1.0 km loop × 3 = 3.0 km").
  - **Explore**: one big loop with as few repeated roads as possible ("Repeated roads: 4%").
  - **Out & Back**: run out half the distance and return the same way, with a turnaround marker.
- Optional preferences: **Avoid busy roads** and **Prefer flat**.
- **+ Generate more routes** under the results asks for other variations (other seeds, bearings or detours) and skips routes that are already shown.
- Numbered direction arrows (1, 2, 3…) on the map and in the PNG show which way to run; S/F marks start and finish (S and F when they differ).
- Every route card shows distance, ascent/descent, estimated time from your pace (mm:ss per km) and mode info. Tap a card for the elevation profile; hover or tap the chart to see that point on the map.
- Save favorites (kept in the browser), rename, delete, open them on the map, export/import them as JSON, and download a 1080×1350 PNG of any route.
- Shares well: title/description, Open Graph and X/Twitter card with a 1200×630 image, canonical URL, JSON-LD (`WebApplication`), web app manifest and icons, `robots.txt` and `sitemap.xml`.

Routes come from [openrouteservice](https://openrouteservice.org) (ORS). The backend calls ORS for the browser, so **the API key never reaches the browser**. There is no login, no database and no tracking.

## Stack

| Part | Technology |
|---|---|
| Frontend | Vite + React + TypeScript, Tailwind CSS (mobile-first) |
| Map | Leaflet + react-leaflet, OpenStreetMap tiles |
| Geometry | Turf.js |
| Charts | Chart.js |
| Image export | html-to-image |
| Backend | Node.js + Hono (ORS proxy, route logic, serves the built frontend) |
| Storage | localStorage (browser) |
| Dev | Laragon (Node.js) + `npm run dev` |
| Production | Docker on the Jejakode VPS (nginx-proxy) – see DEPLOY.md |

```
run-planner/
├── frontend/src/
│   ├── components/   Map, Controls, RouteCard, ElevationChart, FavoritesList, Onboarding
│   ├── lib/          pace.ts, storage.ts, exportImage.ts, api.ts, profile.ts, routes.ts
│   └── App.tsx
├── backend/src/
│   ├── index.ts      server entry (reads .env, serves API + frontend)
│   ├── app.ts        routes: POST /api/route, GET /api/health, cache, rate limit
│   ├── ors.ts        ORS client + error mapping
│   ├── geo.ts        overlap, dedupe, ascent/descent, out & back cut
│   ├── search.ts     sort, dedupe, name, shape the response
│   └── modes/        shortLoops.ts, explore.ts, outAndBack.ts, roundTrip.ts
├── backend/test/     Vitest tests + ORS GeoJSON fixtures
├── Dockerfile
├── docker-compose.yml   production compose (Jejakode VPS)
├── redeploy.sh          production redeploy script
├── DEPLOY.md
└── .env.example
```

## 1. Get an openrouteservice API key

openrouteservice is run by HeiGIT, and its keys are managed in the HeiGIT account (the old `openrouteservice.org/dev` links now redirect there).

1. Go to <https://account.heigit.org>, sign up for a free account and confirm your e-mail.
2. Open the openrouteservice dashboard (<https://playground.heigit.org>) and create a token on the free **Standard** plan.
3. Copy the key.
4. In the project folder, copy the example env file and paste the key:

   ```powershell
   copy .env.example .env
   ```

   ```
   ORS_API_KEY=paste-your-key-here
   PORT=8080
   ```

The free Standard plan allows a limited number of direction requests per day and per minute (see <https://account.heigit.org/info/plans>; it was about 2,000/day and 40/min). One search uses roughly 5–10 requests, and identical searches are cached for 6 hours.

If `ORS_API_KEY` is empty the app still opens, shows **"OpenRouteService API key is not set."**, and `/api/route` answers with the same message.

## 2. Development (Laragon + npm, no Docker)

Docker is only used for production. For development, use [Laragon](https://laragon.org)'s Node.js (or any Node.js 20.19+ / 22.12+ with npm) and run both parts with `npm run dev`. There is no database, so no other Laragon service needs to be running.

Open two terminals (Laragon → **Terminal**) in the project folder:

```powershell
# terminal 1 – backend on http://localhost:8080 (reads ../.env, restarts on save)
cd backend
npm install
npm run dev
```

```powershell
# terminal 2 – frontend on http://localhost:5173 (hot reload, proxies /api to :8080)
cd frontend
npm install
npm run dev
```

Open <http://localhost:5173>.

Other scripts:

```powershell
cd backend;  npm run build; npm test   # TypeScript build + Vitest
cd frontend; npm run build; npm test   # type-check + Vite build + Vitest
```

To try the production build locally without Docker: `npm run build` in both folders, then `cd backend; npm start` and open <http://localhost:8080>.

## 3. Production (Jejakode VPS, Docker)

Docker is for production only. The app runs as one container behind the shared nginx-proxy + Let's Encrypt companion on the Jejakode VPS. Everything about it (evidence, first install, `redeploy.sh`, rollback, troubleshooting) is in **[DEPLOY.md](DEPLOY.md)**. In short, on the VPS:

```bash
cp .env.example .env && chmod 600 .env   # fill ORS_API_KEY, APP_DOMAIN, LETSENCRYPT_EMAIL
chmod +x redeploy.sh
./redeploy.sh                            # build, replace the container, check health and HTTPS
```

`docker-compose.yml` has no host ports: traffic reaches the container only through nginx-proxy on the external `shared-network`.

## 4. Other hosts

The image is self-contained (frontend + backend on one port). The only setting you need is `ORS_API_KEY`; `PORT` defaults to 8080. Browsers only allow **Use my location** on HTTPS (or localhost), so serve the app over HTTPS. The platforms below build the `Dockerfile` directly (they do not use `docker-compose.yml`) and give you HTTPS automatically.

### Railway

1. Push the repository to GitHub.
2. In Railway: **New Project → Deploy from GitHub repo**, pick the repository. Railway detects the `Dockerfile`.
3. In the service's **Variables**, add `ORS_API_KEY`. (Railway sets `PORT` itself; the server reads it.)
4. In **Settings → Networking**, click **Generate Domain**.

### Render

1. Push the repository to GitHub.
2. In Render: **New → Web Service**, connect the repository, **Language: Docker**.
3. Under **Environment**, add `ORS_API_KEY` (Render sets `PORT`; leave it).
4. Optionally set **Health Check Path** to `/api/health`. Create the service.

### Fly.io

```bash
fly launch --no-deploy            # detects the Dockerfile; choose a name and region
fly secrets set ORS_API_KEY=your-key
fly deploy
```

In the generated `fly.toml`, make sure `internal_port = 8080` under `[http_service]`. Optionally add a check:

```toml
[[http_service.checks]]
  method = "GET"
  path = "/api/health"
  interval = "30s"
  timeout = "5s"
```

## SEO and sharing

`frontend/index.html` holds the meta tags. Absolute URLs (canonical, `og:url`, `og:image`, JSON-LD) are written as `__SITE_URL__`: the backend replaces it with `SITE_URL` (Docker sets `https://APP_DOMAIN`) or, when that is empty, with the request's host and `X-Forwarded-Proto`; Vite fills in its own origin during `npm run dev`. The backend also serves `/robots.txt` (API disallowed) and `/sitemap.xml`, and answers 404 for unknown paths (the app has one page).

The share image and icons in `frontend/public/` (`og-image.png`, `icon-192.png`, `icon-512.png`, `apple-touch-icon.png`) are rendered from the SVG sources in `frontend/design/`. After editing a source, render it again at the same size with any SVG-to-PNG tool (they were made with `@resvg/resvg-js`). Check a deployed page with a link preview tool such as the Facebook Sharing Debugger or opengraph.xyz.

## API

`POST /api/route`

```json
{ "mode": "explore", "start": [106.8272, -6.1754], "targetKm": 3,
  "preferences": { "avoidBusyRoads": false, "preferFlat": false } }
```

`mode` is `shortLoops`, `explore`, `outAndBack` or `custom`; `start` is `[lon, lat]`; `targetKm` is 1–30 (required for loops, optional or `null` for `custom`).

```json
{ "mode": "custom", "waypoints": [[121.4356, 1.1572], [121.4409, 1.1572], [121.4356, 1.1572]],
  "targetKm": 4, "preferences": { "avoidBusyRoads": false, "preferFlat": false } }
```

`waypoints` (custom only) is start, stops…, finish as `[lon, lat]` (2–10 points; finish = start for a route back to the start). Optional `round` (0–20) and `exclude` (up to 40 already shown routes as `[lon, lat]` lines) power **Generate more**: each round uses other seeds/bearings/detours and drops routes that duplicate an excluded one; searches with `exclude` are not cached. The answer is `{ "routes": [...] }` with 1–5 routes, each with `name`, `distanceKm`, `ascent`, `descent`, `modeInfo`, a GeoJSON `geojson` Feature (LineString of `[lon, lat, ele]`), and an elevation `profile` of `[km, m, lon, lat]` points; plus `laps`/`loopKm` (Short Loops), `overlapPct` (Explore) or `turnaround` (Out & Back). Errors come back as `{ "error": "..." }` in English.

`GET /api/health` → `{ "status": "ok", "orsKeySet": true }`

## How routes are built

- **Distance tolerance** is ±10% in every mode; each search returns up to 5 routes.
- **Short Loops**: two loop sizes between 0.5 and 1 km that divide the target evenly (e.g. 3 km → 1.0 km and 0.6 km), 3 seeds each, ORS `round_trip` with `points: 3`. Each loop gets the whole number of laps that lands closest to the target.
- **Explore**: ORS `round_trip` with `length` = target, seeds 0–4, `points` 3, 4, 5, 3, 4. Sorted by repeated-road percentage.
- **Out & Back**: 8 bearings (N, NE, …). A destination is placed (target/2)/1.3 km away in a straight line, routed home → destination, cut at exactly target/2 with `turf.lineSliceAlong`, then joined with its reverse. Routes shorter than 90% of target/2 (dead ends) and duplicates are dropped.
- **Length correction**: a `round_trip` outside ±10% is requested again with `length × target / result`, at most twice.
- **Overlap %**: resample every 10 m; a point overlaps when another part of the route that is more than 100 m away along the route lies within 15 m.
- **Duplicates**: two routes are the same when more than 70% of either one's points lie within 20 m of the other; the better-ranked one is kept.
- **Elevation**: ORS `elevation: true`; resampled every 10 m and smoothed with a 7-point moving average before ascent/descent are summed.
- **Prefer flat**: sort by total ascent; in Explore the overlap rank and the ascent rank are added together.
- **Avoid busy roads**: `options.profile_params.weightings.quiet = 1`.
- **Cache**: in memory, 6 hours, key = mode + start rounded to 4 decimals (~11 m) + target + preferences, max 500 entries.
- **Rate limit**: 20 searches per IP per 10 minutes.

## Tests

`backend/test` uses Vitest with ORS GeoJSON response fixtures (`backend/test/fixtures`, regenerated by `node test/fixtures/generate-fixtures.mjs`). They cover overlap %, dedupe, ascent/descent and smoothing, the out & back cut, round-trip length correction, each mode against a fake ORS client, sorting/labels, cache, rate limit and the HTTP API (including the missing-key message and that the key is never returned). `frontend/src/lib/*.test.ts` covers pace parsing and time estimates, favorites JSON export/import, `turf.simplify` of saved routes and the PNG file name.

`backend/test/uiTestServer.ts` is a test tool only (not in the Docker image): it runs the real app with a fake ORS client built from the fixtures on port 8081, so the UI can be clicked through without an API key (`npx tsx test/uiTestServer.ts` after building the frontend). Those routes are fixture shapes moved to your home point, not real streets.

## Decisions I made

These were not fixed by the spec, so I chose what seemed most reasonable:

1. **Distance range 1–30 km** (validated in the UI and the API).
2. **Fewer than 3 routes**: when the road network only allows 1–2 routes within ±10%, those are shown rather than nothing. With zero routes the friendly "No 3 km routes found from this point…" message is shown.
3. **Request budget**: Explore asks 5 seeds; Short Loops asks 6 (2 loop sizes × 3 seeds); Out & Back asks 8 bearings. Length correction only re-requests as many candidates as are still missing to reach 5 results, so a typical search stays at 5–10 ORS requests. At most 4 ORS requests run at once.
4. **Short Loops display**: the map, arrows and elevation chart show one loop ("Elevation (one loop)"); distance, ascent/descent and time on the card are totals for all laps.
5. **Out & Back arrows** are drawn on the outbound half only (the return uses the same road). Mode info reads "Turnaround at 1.5 km".
6. **Route names** use 8 compass directions: the bearing from home to the turnaround (Out & Back) or to the route's centre (loops).
7. **Explore + Prefer flat**: rank by overlap + rank by ascent (lower is better), ties broken by overlap.
8. **Cache**: 6-hour TTL, start rounded to 4 decimals; the rounded start is also what is sent to ORS so cached and fresh results match. Rate limiting counts every valid search, including cached ones.
9. **Client IP for the rate limit**: the header the hosting proxy sets (`Fly-Client-IP`, `CF-Connecting-IP`, `X-Real-IP`), else the first `X-Forwarded-For` entry, else the socket address. These headers can be faked by a client when the container is reachable without a proxy, which only lets that client skip its own limit; in production put the app behind a proxy (all the platforms above do this).
10. **Favorites** store name, mode, simplified GeoJSON (`turf.simplify`, ~3 m tolerance, elevation kept as the 3rd coordinate), distance, ascent/descent and date, plus the mode-info text and the turnaround point so a saved route can be redrawn and exported the same way. Opening a favorite replaces the current results on the map. Import adds favorites whose id is new and skips ones already saved.
11. **Attribution** in the app and in the PNG reads "© OpenStreetMap contributors · Routes: openrouteservice" (the spec's "Rute" was translated to English, as all UI text is English).
12. **PNG export** builds an off-screen 1080×1350 page with its own Leaflet map (OSM tiles with `crossOrigin`), the route, start/finish and turnaround markers, stats, an inline SVG mini elevation chart and the attribution, waits for the tiles, then renders it with `html-to-image`.
13. **Onboarding** shows once (remembered in localStorage) and can be skipped.
14. **Home and points** only change in pick mode (after choosing Pick on map, Home before it is set, Settings › Move home, Add a stop or Move); then a map tap sets the point, or the highlighted marker can be dragged. Changing them keeps the current results until you generate again.
15. **Errors** shown to users: missing key, invalid key, ORS quota exceeded, ORS unreachable, no routes, too many searches, invalid input; all in English.
16. **Pace** accepts 2:00–30:00 per km; an invalid value is highlighted and the last valid pace keeps being used.
17. **Custom routes**: the user's points are snapped within 350 m. Without a target, the route through the points plus up to 3 ORS alternatives (A → B only) is returned. With a target longer than that route, one detour point is placed beside one of the 2 longest legs (both sides; position 50% / 30% / 70% … along the leg per round, snapped within 1 km) and its offset is corrected up to twice to land within ±10%. A route through the points that is already longer than the target is kept as is (it cannot be shortened). Two custom routes count as the same only when more than 90% of each one's points lie within 20 m of the other, because every variation must pass the same points.
18. **Generate more**: Explore uses the next 5 seeds, Short Loops the next 6, Out & Back turns its 8 bearings by 22.5° on odd rounds and aims 20% farther/15% nearer on later rounds, custom routes move the detour along the leg (without a target, each round aims 25% longer than the direct route). Results are lettered on after the ones shown (Route F, G, …).
