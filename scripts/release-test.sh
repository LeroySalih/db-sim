#!/usr/bin/env bash
# The tests a release must pass before it goes live (run by .github/workflows/release.yml on the
# merged main; run it yourself before saying something is ready). In order:
#   1. lint, unit and component tests (Vitest), and the production build (type check included)
#   2. the end-to-end tests in a real browser (Playwright): the workflows, DINO sign-in and UMS
#      sign-in against their fakes
#   3. builds the Docker images and starts them beside any live stack (own project, names, image
#      tags, port and network: scripts/release-test/compose.yml), sign-in in UMS mode
#   4. smoke test with curl against the containers: site, key pages, assets, sign-in server
#   5. tears the stack down (also on failure)
# Exits non-zero on any failure. Needs Docker with Compose 2.24+, Node 22.15+, npm dependencies and
# Playwright's Chromium (npx playwright install --with-deps chromium).
#
#   RELEASE_TEST_PORT   host port for the site (default 18085, on 127.0.0.1 only)
#   KEEP_STACK=1        leave the stack running at the end, to look at a failure
set -euo pipefail
cd "$(dirname "$0")/.."

PORT="${RELEASE_TEST_PORT:-18085}"
export RELEASE_TEST_PORT="$PORT"
BASE="http://127.0.0.1:$PORT"
compose() { docker compose -f compose.yml -f scripts/release-test/compose.yml "$@"; }
step() { printf '\n== %s\n' "$*"; }
fail() { echo "::error::release-test: $*" >&2; exit 1; }

TMP="$(mktemp -d)"
STACK=0
teardown() {
  local code=$?
  rm -rf "$TMP"
  if [ "$STACK" = 1 ]; then
    if [ "$code" -ne 0 ]; then
      echo "--- container logs (last 60 lines each)"
      compose logs --no-color --tail 60 2>/dev/null || true
    fi
    if [ "${KEEP_STACK:-}" = "1" ]; then
      echo "KEEP_STACK=1: the stack is still up at $BASE (stop it: docker compose -p db-sim-release-test down)"
    else
      compose down --remove-orphans >/dev/null 2>&1 || true
    fi
  fi
  if [ "$code" -eq 0 ]; then echo "release-test: PASSED"; else echo "release-test: FAILED (exit $code)" >&2; fi
}
trap teardown EXIT

[ -d node_modules ] || { step "npm ci"; npm ci; }

step "Lint"
npm run lint
step "Unit and component tests"
npm test
step "Production build (type check included)"
npm run build

step "End-to-end tests (Playwright)"
CI=true npm run e2e
CI=true npm run e2e:dino
CI=true npm run e2e:ums

step "Build the Docker images"
STACK=1
compose down --remove-orphans >/dev/null 2>&1 || true   # a stack left over from an earlier run
compose build

step "Start the stack"
compose up -d --wait --wait-timeout 120

step "Smoke test on $BASE"
# get <path> <expected status> [text the body must contain]
get() {
  local path="$1" want="$2" text="${3:-}" got
  got=$(curl -sS -o "$TMP/body" -D "$TMP/headers" -w '%{http_code}' --max-time 10 "$BASE$path") || fail "$path: no answer"
  [ "$got" = "$want" ] || { head -c 400 "$TMP/body" >&2; fail "$path: HTTP $got, wanted $want"; }
  if [ -n "$text" ] && ! grep -qF -- "$text" "$TMP/body"; then head -c 400 "$TMP/body" >&2; fail "$path: the page does not contain \"$text\""; fi
  echo "OK  $path ($got)${text:+ contains \"$text\"}"
}
get /healthz 200 "ok"
for page in / /lessons /app; do get "$page" 200 '<div id="root"'; done
asset=$(grep -o '/assets/[^"]*\.js' "$TMP/body" | sed -n 1p)   # sed reads all input: no SIGPIPE under pipefail
[ -n "$asset" ] || fail "no /assets/*.js script on /app"
get "$asset" 200
get /bff/healthz 200 "ok"
# The sign-in server is this stack's own (UMS mode), reached through nginx, and nobody is signed in.
get /bff/session 200 '"signedOut"'
get /bff/nothing-here 404
