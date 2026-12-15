#!/usr/bin/env bash
# Redeploy run-planner on the Jejakode VPS.
#
# Routine, non-destructive steps only: check target -> fast-forward the checkout -> validate compose ->
# build a new image tagged with the Git revision -> replace the one web container -> verify health ->
# record the release. run-planner has no database, migrations, workers, scheduler or persistent files.
#
# It never runs `down`, prunes images/volumes, resets Git, or touches nginx-proxy, acme or shared-network.
# Compose replaces the container in place: expect a few seconds of 502 while the new container starts.
#
# Usage:  ./redeploy.sh [--no-git] [--skip-public-check] [-h|--help]
set -Eeuo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

PROJECT_NAME="run-planner"
SERVICE="run-planner"
COMPOSE_FILE="docker-compose.yml"
ENV_FILE=".env"
RECORD_DIR=".deploy"
HEALTH_TIMEOUT_S=90
PUBLIC_RETRIES=6

USE_GIT=true
PUBLIC_CHECK=true
STAGE="start"

usage() {
  cat <<'USAGE'
Usage: ./redeploy.sh [options]

Redeploys run-planner from this directory (works from any caller directory).

Options:
  --no-git             Deploy the files already in this directory (no git fetch/fast-forward).
                       The image is tagged with a timestamp instead of a Git revision.
  --skip-public-check  Skip the HTTPS check of https://$APP_DOMAIN/api/health.
  -h, --help           Show this help.

Needs: docker with the compose plugin, git (unless --no-git), a server-side .env with
ORS_API_KEY, APP_DOMAIN and LETSENCRYPT_EMAIL, and the external proxy network.
USAGE
}

while (($#)); do
  case "$1" in
    --no-git) USE_GIT=false ;;
    --skip-public-check) PUBLIC_CHECK=false ;;
    -h|--help) usage; exit 0 ;;
    *) printf 'ERROR: unknown option: %s\n' "$1" >&2; usage >&2; exit 2 ;;
  esac
  shift
done

log() { printf '\n==> %s\n' "$*"; }
info() { printf '    %s\n' "$*"; }
die() { printf '\nERROR [%s]: %s\n' "$STAGE" "$*" >&2; exit 1; }
trap 'printf "\nERROR: failed in stage \"%s\" at line %s (exit %s). Nothing was rolled back automatically.\n" "$STAGE" "$LINENO" "$?" >&2' ERR

# Same compose arguments for every call.
compose() { docker compose --project-name "$PROJECT_NAME" -f "$COMPOSE_FILE" --env-file "$ENV_FILE" "$@"; }

# Reads a non-secret value from .env without sourcing the file.
env_value() {
  { grep -E "^$1=" "$ENV_FILE" || true; } | tail -n 1 | cut -d= -f2- | tr -d '\r' | sed -e 's/^["'\'']//' -e 's/["'\'']$//'
}

# ---------------------------------------------------------------- preflight
STAGE="preflight"
log "Preflight"
command -v docker >/dev/null 2>&1 || die "docker is not installed"
docker compose version >/dev/null 2>&1 || die "the docker compose plugin is not available"
docker info >/dev/null 2>&1 || die "cannot reach the Docker daemon (check permissions for this user)"
[[ -f "$COMPOSE_FILE" ]] || die "$COMPOSE_FILE not found in $SCRIPT_DIR"
[[ -f Dockerfile ]] || die "Dockerfile not found in $SCRIPT_DIR"
[[ -f "$ENV_FILE" ]] || die "$ENV_FILE not found. Copy .env.example to .env and fill it in (chmod 600 .env)"
grep -q '"name": "run-planner-backend"' backend/package.json 2>/dev/null \
  || die "this directory does not look like the run-planner repository"

# Required settings: check presence only, never print the key.
grep -Eq '^ORS_API_KEY=.+' "$ENV_FILE" || die "ORS_API_KEY is empty in $ENV_FILE"
APP_DOMAIN="$(env_value APP_DOMAIN)"
[[ -n "$APP_DOMAIN" ]] || die "APP_DOMAIN is empty in $ENV_FILE"
[[ -n "$(env_value LETSENCRYPT_EMAIL)" ]] || die "LETSENCRYPT_EMAIL is empty in $ENV_FILE"
PROXY_NETWORK="$(env_value PROXY_NETWORK)"
PROXY_NETWORK="${PROXY_NETWORK:-shared-network}"
DEPLOY_BRANCH="$(env_value DEPLOY_BRANCH)"
DEPLOY_BRANCH="${DEPLOY_BRANCH:-main}"

perms="$(stat -c '%a' "$ENV_FILE" 2>/dev/null || echo '')"
if [[ -n "$perms" && "${perms: -1}" != "0" ]]; then
  info "WARNING: $ENV_FILE is readable by other users (mode $perms). Consider: chmod 600 $ENV_FILE"
fi

docker network inspect "$PROXY_NETWORK" --format '{{.Name}}' >/dev/null 2>&1 \
  || die "external network '$PROXY_NETWORK' does not exist (shared infrastructure; not created by this script)"
for c in nginx-proxy nginx-proxy-acme; do
  status="$(docker inspect --format '{{.State.Status}}' "$c" 2>/dev/null || true)"
  [[ "$status" == "running" ]] || info "WARNING: container '$c' is '${status:-missing}'; HTTPS routing may not work"
done
info "Domain: $APP_DOMAIN  network: $PROXY_NETWORK  branch: $DEPLOY_BRANCH"

# ---------------------------------------------------------------- current release
STAGE="record-current"
PREV_CONTAINER="$(compose ps -q "$SERVICE" 2>/dev/null || true)"
PREV_IMAGE=""
if [[ -n "$PREV_CONTAINER" ]]; then
  PREV_IMAGE="$(docker inspect --format '{{.Config.Image}}' "$PREV_CONTAINER" 2>/dev/null || true)"
fi
info "Running image before deploy: ${PREV_IMAGE:-none (first start)}"

# ---------------------------------------------------------------- source update
STAGE="source"
PREV_REV=""
if $USE_GIT; then
  log "Updating source (fast-forward only)"
  command -v git >/dev/null 2>&1 || die "git is not installed (use --no-git to deploy the current files)"
  git rev-parse --is-inside-work-tree >/dev/null 2>&1 || die "not a Git checkout (use --no-git to deploy the current files)"
  branch="$(git rev-parse --abbrev-ref HEAD)"
  [[ "$branch" == "$DEPLOY_BRANCH" ]] || die "checked-out branch is '$branch', expected '$DEPLOY_BRANCH'"
  [[ -z "$(git status --porcelain --untracked-files=no)" ]] \
    || die "the working tree has uncommitted changes to tracked files; resolve them first (nothing was discarded)"
  PREV_REV="$(git rev-parse HEAD)"
  git fetch --quiet origin "$DEPLOY_BRANCH"
  if ! git merge --ff-only --quiet "origin/$DEPLOY_BRANCH"; then
    die "the server branch has diverged from origin/$DEPLOY_BRANCH; not merging or resetting automatically"
  fi
  REV="$(git rev-parse HEAD)"
  IMAGE_TAG="$(git rev-parse --short=12 HEAD)"
  if [[ "$PREV_REV" == "$REV" ]]; then
    info "Already at $IMAGE_TAG (rebuilding the same revision)"
  else
    info "Updated ${PREV_REV:0:12} -> $IMAGE_TAG"
    git --no-pager diff --stat "$PREV_REV" "$REV" -- Dockerfile docker-compose.yml .env.example backend/package.json frontend/package.json || true
  fi
else
  log "Using the files already in $SCRIPT_DIR (--no-git)"
  REV="(no git)"
  IMAGE_TAG="manual-$(date -u +%Y%m%d%H%M%S)"
fi
export IMAGE_TAG

# ---------------------------------------------------------------- validate + build
STAGE="validate"
log "Validating compose configuration"
compose config --quiet || die "compose configuration is invalid or a required .env value is missing"

STAGE="build"
log "Building image run-planner:$IMAGE_TAG (tests run inside the build: type-check + vite build)"
compose build --pull "$SERVICE"

# ---------------------------------------------------------------- migrations
# run-planner has no database and no migrations: nothing to back up or migrate.

# ---------------------------------------------------------------- rollout
STAGE="rollout"
log "Replacing the $SERVICE container"
compose up -d --no-build "$SERVICE"

# ---------------------------------------------------------------- verification
STAGE="verify-health"
log "Waiting for the container to become healthy (max ${HEALTH_TIMEOUT_S}s)"
container="$(compose ps -q "$SERVICE")"
[[ -n "$container" ]] || die "no $SERVICE container is running after 'up'"
deadline=$((SECONDS + HEALTH_TIMEOUT_S))
health=""
while ((SECONDS < deadline)); do
  health="$(docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}' "$container" 2>/dev/null || true)"
  [[ "$health" == "healthy" ]] && break
  [[ "$health" == "unhealthy" ]] && break
  sleep 3
done
if [[ "$health" != "healthy" ]]; then
  compose logs --tail 40 "$SERVICE" >&2 || true
  die "container is '${health:-unknown}' after ${HEALTH_TIMEOUT_S}s"
fi
info "Container is healthy"

STAGE="verify-smoke"
log "Smoke checks inside the container"
health_json="$(compose exec -T "$SERVICE" wget -qO- http://127.0.0.1:8080/api/health)" || die "/api/health did not answer"
grep -q '"status":"ok"' <<<"$health_json" || die "/api/health answered: $health_json"
grep -q '"orsKeySet":true' <<<"$health_json" || die "the app reports that ORS_API_KEY is not set"
page="$(compose exec -T "$SERVICE" wget -qO- http://127.0.0.1:8080/)" || die "the web page did not answer"
grep -q '<div id="root">' <<<"$page" || die "the web page was not served"
info "API health OK, ORS key present, frontend served"

STAGE="verify-public"
if $PUBLIC_CHECK; then
  log "Public HTTPS check: https://$APP_DOMAIN/api/health"
  if command -v curl >/dev/null 2>&1; then
    ok=false
    for ((i = 1; i <= PUBLIC_RETRIES; i++)); do
      public_json="$(curl -fsS --max-time 10 "https://$APP_DOMAIN/api/health" 2>/dev/null || true)"
      if grep -q '"status":"ok"' <<<"$public_json"; then
        ok=true
        break
      fi
      sleep 5
    done
    if $ok; then
      info "HTTPS OK"
    else
      die "https://$APP_DOMAIN/api/health is not reachable yet (check DNS A/AAAA, ports 80/443, acme logs). The new container is running."
    fi
  else
    info "WARNING: curl is not installed; public HTTPS was not checked"
  fi
fi

# ---------------------------------------------------------------- record
STAGE="record"
mkdir -p "$RECORD_DIR"
printf '%s\trev=%s\timage=run-planner:%s\tprevious_image=%s\tprevious_rev=%s\n' \
  "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$REV" "$IMAGE_TAG" "${PREV_IMAGE:-none}" "${PREV_REV:-none}" >>"$RECORD_DIR/releases.log"

trap - ERR
log "Deployed run-planner:$IMAGE_TAG"
info "Release log: $RECORD_DIR/releases.log"
if [[ -n "$PREV_IMAGE" && "$PREV_IMAGE" != "run-planner:$IMAGE_TAG" ]]; then
  info "Rollback (previous image is kept; this script never prunes it):"
  info "  IMAGE_TAG=${PREV_IMAGE#run-planner:} docker compose --project-name $PROJECT_NAME -f $COMPOSE_FILE --env-file $ENV_FILE up -d --no-build $SERVICE"
  if [[ -n "$PREV_REV" ]]; then
    info "  and, to keep the code in step: git checkout $PREV_REV (detached) until the fix is on $DEPLOY_BRANCH"
  fi
fi
exit 0
