#!/usr/bin/env bash
# Smoke-test a LodgeWare image: first-run, public pages, login page, data persistence.
# No third-party keys are set. Does not publish anything.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

IMAGE="${LODGEWARE_IMAGE:-lodgeware:local}"
PROJECT="${LODGEWARE_SMOKE_PROJECT:-lodgeware-smoke}"
PORT="${LODGEWARE_SMOKE_PORT:-3000}"
COMPOSE=(docker compose -p "$PROJECT" -f docker-compose.yml)

log() { echo "smoke: $*"; }

cleanup() {
  "${COMPOSE[@]}" down -v --remove-orphans >/dev/null 2>&1 || true
}
if [ "${LODGEWARE_SMOKE_KEEP:-}" != "1" ]; then
  trap cleanup EXIT
fi

# Isolated project; dummy first-run env; no AI / Stripe / SMTP / Turnstile keys.
export TENANT_SLUG=smoke
export LODGE_NAME="Smoke Test Lodge"
export LODGE_NUMBER=1
export ADMIN_EMAIL=secretary@example.com
export ADMIN_PASSWORD='smoke-test-only-password-not-for-production'
export NEXTAUTH_SECRET="${NEXTAUTH_SECRET:-$(openssl rand -hex 32)}"
export NEXTAUTH_URL="http://127.0.0.1:${PORT}"
export SITE_URL="http://127.0.0.1:${PORT}"
export LODGEWARE_PORT="$PORT"
unset AI_API_KEY XAI_API_KEY STRIPE_SECRET_KEY STRIPE_PUBLISHABLE_KEY STRIPE_WEBHOOK_SECRET
unset SMTP_HOST SMTP_USER SMTP_PASS TURNSTILE_SECRET TURNSTILE_SITE_KEY NEXT_PUBLIC_TURNSTILE_SITE_KEY
unset GRANDVIEW_API_KEY VAPID_PRIVATE_KEY VAPID_PUBLIC_KEY VAPID_SUBJECT
unset WEB_PUSH_VAPID_PUBLIC_KEY WEB_PUSH_VAPID_PRIVATE_KEY WEB_PUSH_VAPID_SUBJECT
unset WEB_PUSH_REMINDER_LEAD_HOURS WEB_PUSH_SCHEDULER

# Use the already-built image (do not rebuild unless asked).
if [ "${LODGEWARE_SMOKE_BUILD:-}" = "1" ]; then
  log "building $IMAGE"
  docker build -t "$IMAGE" -t lodgeware:local .
else
  if ! docker image inspect "$IMAGE" >/dev/null 2>&1; then
    echo "smoke: image $IMAGE is not present. Build it first or set LODGEWARE_SMOKE_BUILD=1." >&2
    exit 1
  fi
  # compose file defaults to lodgeware:local — tag that if needed
  if [ "$IMAGE" != "lodgeware:local" ]; then
    docker tag "$IMAGE" lodgeware:local
  fi
fi

cleanup
log "compose up ($IMAGE) on port $PORT, no optional keys"
"${COMPOSE[@]}" up -d --no-build

# Wait for HTTP 200 on /
ok=0
for i in $(seq 1 60); do
  code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 3 "http://127.0.0.1:${PORT}/" || true)
  if [ "$code" = "200" ]; then
    ok=1
    break
  fi
  sleep 2
done
if [ "$ok" != 1 ]; then
  echo "smoke: public site did not return 200" >&2
  "${COMPOSE[@]}" logs --tail 80 >&2 || true
  exit 1
fi

login_code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 5 "http://127.0.0.1:${PORT}/login")
if [ "$login_code" != "200" ]; then
  echo "smoke: /login returned $login_code, expected 200" >&2
  exit 1
fi
log "GET / and GET /login both returned 200"

# Contact form should not crash when SMTP is unset (503, not 5xx crash / 500).
contact_code=$(curl -s -o /tmp/lodgeware-smoke-contact.json -w '%{http_code}' --max-time 10 \
  -F "name=Smoke Visitor" -F "email=visitor@example.com" -F "message=Hello from the smoke test." \
  "http://127.0.0.1:${PORT}/api/contact" || true)
if [ "$contact_code" = "500" ]; then
  echo "smoke: contact endpoint crashed with 500 when no mail is configured" >&2
  cat /tmp/lodgeware-smoke-contact.json >&2 || true
  exit 1
fi
log "POST /api/contact without SMTP returned $contact_code (not 500)"

# Marker file in the volume, then recreate the container.
cid=$("${COMPOSE[@]}" ps -q lodgeware)
docker exec "$cid" sh -c 'echo smoke-persist > /data/uploads/smoke-marker.txt'
# Recreate without wiping the volume (-v is only on cleanup).
"${COMPOSE[@]}" up -d --force-recreate --no-build
ok=0
for i in $(seq 1 45); do
  code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 3 "http://127.0.0.1:${PORT}/" || true)
  if [ "$code" = "200" ]; then
    ok=1
    break
  fi
  sleep 2
done
if [ "$ok" != 1 ]; then
  echo "smoke: site did not return 200 after container recreate" >&2
  exit 1
fi
cid=$("${COMPOSE[@]}" ps -q lodgeware)
if ! docker exec "$cid" sh -c 'test -f /data/uploads/smoke-marker.txt && test -f /data/dev.db && test -f /data/tenant.json'; then
  echo "smoke: data did not persist across container recreate" >&2
  exit 1
fi
log "data persisted across container recreate (tenant.json, dev.db, uploads)"

# Documented one-command upgrade (recreate with the same volume).
"${COMPOSE[@]}" up -d --no-build
code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 5 "http://127.0.0.1:${PORT}/")
if [ "$code" != "200" ]; then
  echo "smoke: documented upgrade command left the site at HTTP $code" >&2
  exit 1
fi
log "docker compose up -d succeeded against the same volume"
log "ok"
