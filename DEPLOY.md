# Deploying run-planner to the Jejakode VPS

Production runs as one Docker container behind the shared `nginx-proxy` + `nginx-proxy-acme` on the external `shared-network`. Development does not use Docker (Laragon + `npm run dev`, see README).

## Evidence

| Fact | Value | Label |
| --- | --- | --- |
| Runtime | Node.js; Vite 7 needs 20.19+ / 22.12+; dev machine runs 22.22. Image uses `node:22-alpine` (Node 20 reached end of life in April 2026) | REPO-VERIFIED |
| Package manager | npm (`package-lock.json` in `backend/` and `frontend/`), `npm ci` in the build | REPO-VERIFIED |
| Processes | One web process: `node backend/dist/index.js`, serves API + built frontend, binds `0.0.0.0:8080` | REPO-VERIFIED (`backend/src/index.ts`, `Dockerfile`) |
| Health route | `GET /api/health` → `{"status":"ok","orsKeySet":…}`; no session, database or outside call | REPO-VERIFIED (`backend/src/app.ts`) |
| Database | None. `mysql-shared` is not used and the container is not given database access | REPO-VERIFIED |
| Workers / scheduler | None | REPO-VERIFIED |
| Persistent data | None (route cache and rate limit live in memory and reset on restart); root filesystem is read-only | REPO-VERIFIED |
| Variables | `ORS_API_KEY` (secret, runtime), `APP_DOMAIN` (also gives `SITE_URL=https://APP_DOMAIN` for canonical/Open Graph URLs and the sitemap), `LETSENCRYPT_EMAIL`, `PROXY_NETWORK`, `MEM_LIMIT`, `DEPLOY_BRANCH` (runtime/compose). No build-time variables; the frontend contains no secrets | REPO-VERIFIED (`.env.example`) |
| Proxy headers | Rate limit uses `X-Real-IP` (set by nginx-proxy), then `X-Forwarded-For` | REPO-VERIFIED (`clientIp` in `backend/src/app.ts`) |
| Proxy `nginx-proxy`, ACME `nginx-proxy-acme`, network `shared-network` | Names from the Jejakode guide | DOCUMENTED-DEFAULT, not yet checked on the VPS |
| Domain, VPS address, deploy branch | Not yet chosen | ASSUMPTION: needs your answer |
| Git remote on the VPS | This folder is not a Git repository yet; `redeploy.sh` expects a Git checkout (or `--no-git`) | REPO-VERIFIED |

## Topology

```text
Internet :80/:443 → nginx-proxy (+ acme) → shared-network → run-planner:8080 (expose only, no host ports)
```

`docker-compose.yml` (project name `run-planner`, service `run-planner`):

- `VIRTUAL_HOST`/`LETSENCRYPT_HOST` = `APP_DOMAIN`, `VIRTUAL_PORT=8080`, `LETSENCRYPT_EMAIL`;
- only the external proxy network (`PROXY_NETWORK`, default `shared-network`); no project-owned shared services;
- `read_only` root filesystem with a `/tmp` tmpfs, all capabilities dropped, `no-new-privileges`, non-root `node` user (from the Dockerfile);
- `mem_limit` (`MEM_LIMIT`, default 384m), log rotation 3 × 10 MB, `restart: unless-stopped`;
- image `run-planner:<git revision>` so the previous image stays available for rollback.

Note: other containers on `shared-network` can reach the app directly and set their own `X-Real-IP`; that only lets them change their own rate-limit bucket.

## First installation (separate, reviewed once)

1. **Preflight** (read-only) on the VPS. With the skill's `scripts/preflight.sh` copied to the server:
   ```bash
   bash preflight.sh --skip-db --domain <APP_DOMAIN> --expected-ip <VPS public IP>
   ```
   Or check by hand: `docker network inspect shared-network --format '{{.Name}} {{.Driver}}'`, `docker inspect nginx-proxy --format '{{.State.Status}}'`, same for `nginx-proxy-acme`, `df -h /var/lib/docker`, `free -h`.
2. **DNS**: create an A record (and AAAA only if it points to this VPS) for `APP_DOMAIN`. Wait until it resolves before the first start, otherwise ACME issuance fails.
3. **Code**: put the project in Git and clone it on the VPS (e.g. `/srv/run-planner`), on the deploy branch (`main` by default).
4. **Secrets**: `cp .env.example .env && chmod 600 .env`, then fill `ORS_API_KEY`, `APP_DOMAIN`, `LETSENCRYPT_EMAIL`. Never commit `.env`.
5. **Make the script executable** once: `chmod +x redeploy.sh` (in Git: `git update-index --chmod=+x redeploy.sh`).
6. Start it with `./redeploy.sh` (it builds, starts, waits for health and checks HTTPS). For the very first run before DNS has spread, use `./redeploy.sh --skip-public-check` and check HTTPS later.
7. Verify: `curl -I http://<APP_DOMAIN>` redirects to HTTPS; `curl -s https://<APP_DOMAIN>/ | grep og:image` shows `https://<APP_DOMAIN>/og-image.png`; `curl https://<APP_DOMAIN>/robots.txt`; `curl https://<APP_DOMAIN>/api/health` shows `"status":"ok","orsKeySet":true`; open the site, generate a route.

## Redeploy: `./redeploy.sh`

Run on the VPS from any directory: `/srv/run-planner/redeploy.sh` (or `bash redeploy.sh`).

| Step | What it does |
| --- | --- |
| Preflight | Needs `docker`, the compose plugin, Docker daemon access, `docker-compose.yml`, `Dockerfile`, `.env` with `ORS_API_KEY`/`APP_DOMAIN`/`LETSENCRYPT_EMAIL` (checks presence, never prints the key), the external network. Warns if `.env` is readable by others or the proxy containers are not running |
| Target guard | Refuses to run outside the run-planner repository, on another branch than `DEPLOY_BRANCH`, or with uncommitted changes to tracked files |
| Source | `git fetch` + `git merge --ff-only origin/<branch>`; stops on divergence (never resets). `--no-git` deploys the files already there |
| Validate | `docker compose config --quiet` (no secret output) |
| Build | `docker compose build --pull`; the image build runs `npm ci`, the TypeScript build and the Vite build. Tag = short Git revision |
| Migrations | None: run-planner has no database, so there is no backup or migration gate |
| Rollout | `docker compose up -d --no-build run-planner` (only this service; no `down`, no `--remove-orphans`, no prune). Expect a few seconds of 502 while the container is replaced |
| Verify | Waits up to 90 s for Docker health `healthy`, then checks `/api/health` (`status ok`, ORS key present) and that the page is served from inside the container, then `https://APP_DOMAIN/api/health` (6 tries; skip with `--skip-public-check`) |
| Record | Appends date, revision, image and previous image to `.deploy/releases.log` and prints the rollback command |

Exit code is non-zero on any failed step; the script never rolls back by itself.

## Rollback

The script prints it at the end. By hand, with the previous tag from `.deploy/releases.log`:

```bash
cd /srv/run-planner
IMAGE_TAG=<previous tag> docker compose --project-name run-planner -f docker-compose.yml --env-file .env up -d --no-build run-planner
```

There is no data to restore. Keep older images until the new release has run fine for a while; image cleanup is a separate, manual decision.

## Troubleshooting

- **502**: the container is still starting or unhealthy: `docker compose logs --tail 50 run-planner`.
- **503 / wrong site**: `APP_DOMAIN` typo or another container uses the same `VIRTUAL_HOST`.
- **No certificate**: DNS A/AAAA, ports 80/443 from outside, `docker logs --tail 50 nginx-proxy-acme`.
- **"OpenRouteService API key is not set."**: `ORS_API_KEY` empty in `.env`; fix it and run `./redeploy.sh` again.
