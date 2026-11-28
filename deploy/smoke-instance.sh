#!/bin/bash
# Post-start smoke test for one LodgeWare instance.
# Usage: deploy/smoke-instance.sh --slug SLUG
# Must not print secrets. A failing smoke test should block an upgrade.
set -euo pipefail

SLUG=""
if [ "${1:-}" = "--slug" ]; then
  SLUG="${2:-}"
fi
if [ -z "$SLUG" ]; then
  echo "Usage: $0 --slug SLUG" >&2
  exit 2
fi

INST="/opt/lodgeware/data/$SLUG/instance.json"
if [ ! -f "$INST" ]; then
  echo "missing $INST" >&2
  exit 1
fi
health=$(python3 -c "import json,sys; print(json.load(open(sys.argv[1])).get('health') or '')" "$INST")
port=$(python3 -c "import json,sys; print(json.load(open(sys.argv[1])).get('port') or '')" "$INST")
[ -n "$health" ] || health="http://127.0.0.1:${port}/"
base=${health%/}

code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 10 "$health" || true)
if [ "$code" != "200" ]; then
  echo "SMOKE FAIL $SLUG health $health -> $code" >&2
  exit 1
fi

headers=$(curl -sI --max-time 10 "$health" | tr -d '\r')
echo "$headers" | grep -qi '^content-security-policy:' || {
  echo "SMOKE FAIL $SLUG missing Content-Security-Policy" >&2
  exit 1
}
echo "$headers" | grep -qi '^x-content-type-options: nosniff' || {
  echo "SMOKE FAIL $SLUG missing X-Content-Type-Options" >&2
  exit 1
}

login=$(curl -s -o /dev/null -w '%{http_code}' --max-time 10 "$base/login" || true)
# login should be reachable (200) on the instance itself
if [ "$login" != "200" ]; then
  echo "SMOKE FAIL $SLUG /login -> $login" >&2
  exit 1
fi

# The release symlink must exist and contain a production build.
current=$(readlink -f "/opt/lodgeware/data/$SLUG/current" || true)
if [ ! -f "$current/apps/web/.next/BUILD_ID" ]; then
  echo "SMOKE FAIL $SLUG current release has no BUILD_ID" >&2
  exit 1
fi

echo "SMOKE_OK $SLUG $health"
