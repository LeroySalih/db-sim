#!/usr/bin/env bash
# Deploy the latest code on the live server (dino.ksa, folder on the prod branch). Run by the
# dashboard agent (app db-sim) after a Release has moved prod:
#   1. git pull (fast-forward only)
#   2. rebuild and restart the containers, then wait until the site, a key page and the sign-in
#      server answer; if they don't, roll back to the previous images and still exit non-zero, so
#      the dashboard reports the deploy as failed
#   3. remove dangling images (never volumes: the db-sim-data volume holds signed-in pupils' work)
# Before the restart, a copy of the work store is made in the volume (/data/backups/db-sim-predeploy.sqlite).
#
# Usage: bash scripts/deploy.sh   (from anywhere; it works in the repo it lives in)
set -euo pipefail

main() {
  cd "$(dirname "$0")/.."
  local before after had_images=0

  if command -v flock >/dev/null 2>&1; then
    exec 9>"$PWD/.deploy.lock"
    flock -n 9 || die "Another deploy is running."
  fi

  step "Pulling the latest code"
  before="$(git rev-parse --short HEAD)"
  git pull --ff-only
  after="$(git rev-parse --short HEAD)"
  if [ "$before" = "$after" ]; then
    echo "Already up to date at $after; rebuilding anyway."
  else
    echo "Updated $before -> $after:"
    git log --oneline "$before..$after" | head -20
  fi

  step "Building and restarting the containers"
  docker network inspect dino-app >/dev/null 2>&1 || docker network create dino-app >/dev/null
  # Keep the running version's images, so a failed deploy can go back to them.
  if docker image inspect db-sim:latest db-sim-bff:latest >/dev/null 2>&1; then
    docker tag db-sim:latest db-sim:previous
    docker tag db-sim-bff:latest db-sim-bff:previous
    had_images=1
  fi
  # (Versions before the server kept any work have no server/admin.ts and nothing to copy.)
  if docker ps --format '{{.Names}}' | grep -qx db-sim-bff && docker exec db-sim-bff test -f server/admin.ts; then
    docker exec db-sim-bff node --experimental-strip-types --disable-warning=ExperimentalWarning server/admin.ts backup \
      || die "Couldn't copy the work store before the deploy; nothing was changed."
  fi
  if ! docker compose up -d --build --remove-orphans || ! healthy; then
    rollback "$before"
  fi

  step "Removing dangling images (volumes are never touched)"
  docker image prune -f >/dev/null || true

  step "Deployed $after"
}

step() { printf '\n==> %s\n' "$*"; }
die() { printf '\nDEPLOY FAILED: %s\n' "$*" >&2; exit 1; }

# The checks after a deploy (and after a rollback).
healthy() {
  wait_for "http://127.0.0.1:8085/healthz" "the site" &&
    wait_for "http://127.0.0.1:8085/lessons" "the lessons page" &&
    wait_for "http://127.0.0.1:8085/bff/healthz" "the sign-in server" &&
    docker exec db-sim-bff node --experimental-strip-types --disable-warning=ExperimentalWarning server/admin.ts counts
}

rollback() {
  local was="$1"
  step "ROLLING BACK to $was"
  docker compose logs --tail 40 || true
  [ "$had_images" = "1" ] || die "The new version failed its checks and there is no earlier version to go back to."
  docker tag db-sim:previous db-sim:latest
  docker tag db-sim-bff:previous db-sim-bff:latest
  docker compose up -d --no-build --remove-orphans || die "Rollback: the previous version did not start."
  healthy || die "Rollback: the previous version $was does not answer either."
  die "The new version failed its checks, so $was is running again."
}

wait_for() {
  local url="$1" what="$2" _
  for _ in $(seq 1 60); do
    if curl -fsS --max-time 3 "$url" >/dev/null 2>&1; then
      echo "OK: $what ($url)"
      return 0
    fi
    sleep 2
  done
  echo "FAILED: $what did not answer at $url after 2 minutes."
  docker compose ps
  return 1
}

# bash has read the whole file before `git pull` can change it.
main "$@"
