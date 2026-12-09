#!/usr/bin/env bash
# The preview copy on the coding server: run by its dashboard agent (app db-sim-preview) after it
# has checked out the pushed claude/* branch in this folder. Rebuilds and restarts the preview's
# own compose project (deploy/preview.compose.yml), so it never touches the live stack, then
# checks it answers. Exits non-zero if the preview does not come up.
set -euo pipefail
cd "$(dirname "$0")/.."
compose() { docker compose -f compose.yml -f deploy/preview.compose.yml "$@"; }

docker network inspect dino-app >/dev/null 2>&1 || docker network create dino-app >/dev/null
compose up -d --build --remove-orphans --wait --wait-timeout 120

# Smoke test from inside the web container (the preview has no host port).
check() { compose exec -T web wget -qO /dev/null "http://127.0.0.1:8080$1" && echo "OK  $1" || { echo "FAILED  $1"; exit 1; }; }
check /healthz
check /
check /lessons
check /bff/healthz
# The work store is on the preview's own volume.
compose exec -T bff node --experimental-strip-types --disable-warning=ExperimentalWarning server/admin.ts counts || { echo "FAILED  work store"; exit 1; }
# Old preview images pile up with every push: drop the ones no container uses (never volumes).
docker image prune -f >/dev/null 2>&1 || true
echo "OK: preview is up at commit $(git rev-parse --short HEAD)"
