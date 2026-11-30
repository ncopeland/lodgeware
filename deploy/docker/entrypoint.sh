#!/bin/bash
# Container entrypoint. Never prints secret values.
# Runs as root briefly to fix /data ownership, then drops to lodgeware.
set -euo pipefail

DATA="${LODGEWARE_DATA:-/data}"
ROOT="${LODGEWARE_ROOT:-/opt/lodgeware}"
WEB="$ROOT/apps/web"
PORT="${PORT:-3000}"

log() { echo "lodgeware: $*"; }

if [ "$(id -u)" = "0" ]; then
  mkdir -p "$DATA" "$DATA/uploads" "$DATA/backups"
  chown -R lodgeware:lodgeware "$DATA"
  exec gosu lodgeware "$0" "$@"
fi

mkdir -p "$DATA/uploads" "$DATA/backups"

# --- first-run env / tenant ---------------------------------------------
need_wizard=0
if [ ! -f "$DATA/.env" ]; then
  if [ -z "${ADMIN_PASSWORD:-}" ] || [ -z "${LODGE_NAME:-}" ]; then
    need_wizard=1
  fi
fi

if [ "$need_wizard" -eq 1 ] && [ ! -f "$DATA/.setup-complete" ]; then
  log "first run: starting setup wizard on port $PORT"
  python3 /opt/lodgeware/setup-wizard.py --data "$DATA" --port "$PORT" || {
    echo "setup wizard failed" >&2
    exit 1
  }
fi

if [ ! -f "$DATA/.env" ]; then
  SLUG="${TENANT_SLUG:-mylodge}"
  if ! [[ "$SLUG" =~ ^[a-z][a-z0-9-]{0,31}$ ]]; then
    echo "Invalid TENANT_SLUG" >&2
    exit 1
  fi
  if [ -z "${NEXTAUTH_SECRET:-}" ]; then
    NEXTAUTH_SECRET=$(openssl rand -hex 32)
  fi
  if [ -z "${ADMIN_PASSWORD:-}" ]; then
    echo "ADMIN_PASSWORD is required for an unattended first run (or use the setup wizard)." >&2
    exit 1
  fi
  SITE="${NEXTAUTH_URL:-${SITE_URL:-http://localhost:${PORT}}}"
  ADMIN_EMAILS="${ADMIN_EMAILS:-${ADMIN_EMAIL:-admin@${SLUG}.local}}"
  umask 077
  cat > "$DATA/.env" << EOF
TENANT_SLUG=$SLUG
LODGEWARE_ROOT=$ROOT
LODGEWARE_DATA=$DATA
TENANT_FILE=$DATA/tenant.json
DATABASE_URL=file:$DATA/dev.db
UPLOAD_DIR=$DATA/uploads
NEXTAUTH_URL=$SITE
SITE_URL=$SITE
NEXTAUTH_SECRET=$NEXTAUTH_SECRET
PORT=$PORT
ADMIN_EMAILS=$ADMIN_EMAILS
ADMIN_PASSWORD=$ADMIN_PASSWORD
EOF
  chmod 600 "$DATA/.env"
  log "wrote $DATA/.env (values not printed)"
fi

# Load /data/.env without printing values.
set -a
# shellcheck disable=SC1091
source "$DATA/.env"
set +a

export LODGEWARE_ROOT="$ROOT"
export LODGEWARE_DATA="$DATA"
export TENANT_FILE="${TENANT_FILE:-$DATA/tenant.json}"
export DATABASE_URL="${DATABASE_URL:-file:$DATA/dev.db}"
export UPLOAD_DIR="${UPLOAD_DIR:-$DATA/uploads}"
export TENANT_SLUG="${TENANT_SLUG:-mylodge}"
export PORT="${PORT:-3000}"

if [ ! -f "$TENANT_FILE" ]; then
  python3 - "$TENANT_FILE" "${TENANT_SLUG}" "${LODGE_NAME:-New Lodge}" "${LODGE_NUMBER:-0}" << 'PY'
import json, sys
from pathlib import Path
dest, slug, name, number = sys.argv[1:5]
short = f"{name} No. {number}"
Path(dest).write_text(json.dumps({
  "slug": slug,
  "name": name,
  "number": str(number),
  "jurisdiction": "Grand Lodge of Iowa",
  "city": "",
  "state": "IA",
  "timezone": "America/Chicago",
  "branding": {"primary": "#1a2744", "accent": "#b8973a", "bg": "#f4f1e8", "ink": "#1c1917"},
  "modules": {
    "trestleboard": True, "calendar": True, "minutes": True, "officers": True,
    "roster": True, "dues": True, "pipeline": True, "tasks": True, "chat": True,
    "stripe": False, "ai_assistant": False, "push": False,
  },
  "integrations": {"grandview": {"enabled": False, "host": "", "ouId": "", "scopes": [],
    "allowLocalHandoffNotes": True, "allowLocalOnlyEvents": True, "notes": ""}},
  "petition": {"enabled": True, "pdfEnabled": False, "onlineEnabled": True,
    "grandviewSync": False, "feeCheckout": False, "defaultFeeCents": 0},
  "payments": {"enabled": False},
  "meeting": {"stated": "To be filled in by the secretary", "time": "", "notes": ""},
  "address": {"street": "", "city": "", "state": "IA", "zip": "", "venueNote": ""},
  "mailing": {"street": "", "city": "", "state": "IA", "zip": ""},
  "contact": {"phone": "", "email": "", "public": False, "source": ""},
  "authentikGroups": {},
  "publicCopy": {
    "shortName": short, "applicationName": short,
    "titleDefault": f"{short}",
    "titleTemplate": f"%s | {short}",
    "metaDescription": f"{short} is a Masonic lodge.",
    "manifestDescription": short,
    "headerLine": "A.F. & A.M.",
    "footerLine": f"{short} A.F. & A.M.",
    "heroBadge": short,
    "heroLead": f"Welcome to {short}.",
    "heroDefaultAlt": short, "heroDefaultCaption": "",
    "sinceTitle": "About the lodge",
    "sinceBody": "Officers can update this wording in the lodge tenant configuration.",
    "galleryTitle": "Gallery", "galleryIntro": "Photographs from the lodge.",
    "contactFromName": f"{short} Website",
    "contactSubjectPrefix": f"{short} contact",
  },
}, indent=2) + "\n")
print("wrote tenant.json")
PY
fi

# --- migrate, optional import, seed --------------------------------------
log "prisma migrate deploy"
(
  cd "$WEB"
  npx prisma migrate deploy
)

FIRST_RUN=0
if [ ! -f "$DATA/dev.db" ]; then
  FIRST_RUN=1
else
  COUNT=$(python3 - "$DATA/dev.db" << 'PY' || echo 0
import sqlite3, sys
con = sqlite3.connect(f"file:{sys.argv[1]}?mode=ro", uri=True)
try:
    n = con.execute("select count(*) from Lodge").fetchone()[0]
except Exception:
    n = 0
print(n)
PY
)
  if [ "${COUNT:-0}" = "0" ]; then
    FIRST_RUN=1
  fi
fi

IMPORT_FILE="${LODGE_IMPORT:-}"
if [ -z "$IMPORT_FILE" ] && [ -f "$DATA/import.tgz" ]; then
  IMPORT_FILE="$DATA/import.tgz"
fi

if [ "$FIRST_RUN" -eq 1 ] && [ -n "$IMPORT_FILE" ] && [ -f "$IMPORT_FILE" ]; then
  log "importing lodge archive (auth accounts not included)"
  (
    cd "$WEB"
    npx tsx scripts/lodge-import.ts --in "$IMPORT_FILE" --slug "$TENANT_SLUG" --data-dir "$DATA"
  )
fi

if [ "$FIRST_RUN" -eq 1 ]; then
  log "seeding first-run admin and lodge row"
  (
    cd "$WEB"
    npx tsx prisma/seed.ts
  )
fi

# --- start ---------------------------------------------------------------
log "starting Next.js on port $PORT"
cd "$WEB"
exec ./node_modules/.bin/next start -H 0.0.0.0 -p "$PORT"
