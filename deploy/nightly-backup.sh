#!/bin/bash
# Nightly backup of every (or one) LodgeWare instance.
# Usage: deploy/nightly-backup.sh [--slug SLUG]
# Copies a consistent SQLite .backup plus uploads, tenant.json, and .env
# into /opt/lodgeware/backups/nightly/{daily,weekly}/<slug>/, keeping 14 daily
# and 8 weekly copies. Values in .env are never printed.
set -euo pipefail

DATA_ROOT=${LODGEWARE_DATA_ROOT:-/opt/lodgeware/data}
BACKUP_ROOT=${LODGEWARE_BACKUP_ROOT:-/opt/lodgeware/backups}/nightly
ONLY_SLUG=""
if [ "${1:-}" = "--slug" ]; then
  ONLY_SLUG="${2:-}"
fi

umask 077
install -d -m 700 "$BACKUP_ROOT/daily" "$BACKUP_ROOT/weekly"

# America/Chicago date labels
day=$(TZ=America/Chicago date +%Y-%m-%d)
week=$(TZ=America/Chicago date +%Y-W%V)
dow=$(TZ=America/Chicago date +%u) # 1=Monday ... 7=Sunday
# Take a weekly copy on Sunday.
WANT_WEEKLY=0
if [ "$dow" = "7" ]; then
  WANT_WEEKLY=1
fi

backup_one() {
  local inst="$1"
  local slug data db dest
  slug=$(python3 -c "import json,sys; print(json.load(open(sys.argv[1]))['slug'])" "$inst")
  data=$(dirname "$inst")
  db=$(python3 -c "import json,sys; print(json.load(open(sys.argv[1])).get('database') or '')" "$inst")
  [ -n "$db" ] || db="$data/dev.db"
  dest="$BACKUP_ROOT/daily/$slug/$day"
  rm -rf "$dest"
  install -d -m 700 "$dest"
  if [ -f "$db" ]; then
    if command -v sqlite3 >/dev/null; then
      sqlite3 "$db" ".backup '$dest/dev.db'"
    else
      cp -a "$db" "$dest/dev.db"
    fi
    chmod 600 "$dest/dev.db"
  else
    echo "WARN $slug: no database at expected path" >&2
  fi
  if [ -d "$data/uploads" ]; then
    mkdir -p "$dest/uploads"
    cp -a "$data/uploads/." "$dest/uploads/"
  fi
  if [ -f "$data/tenant.json" ]; then
    cp -a "$data/tenant.json" "$dest/tenant.json"
  fi
  if [ -f "$data/.env" ]; then
    cp -a "$data/.env" "$dest/env"
    chmod 600 "$dest/env"
  fi
  if [ -f "$inst" ]; then
    cp -a "$inst" "$dest/instance.json"
  fi
  # Backups are root-only, regardless of who owns the live data dir.
  chown -R root:root "$dest"
  chmod 700 "$dest"
  find "$dest" -type d -exec chmod 700 {} +
  find "$dest" -type f -exec chmod 600 {} +
  chmod 700 "$BACKUP_ROOT" "$BACKUP_ROOT/daily" "$BACKUP_ROOT/weekly" "$(dirname "$dest")" 2>/dev/null || true
  echo "daily $slug $day"
  if [ "$WANT_WEEKLY" -eq 1 ]; then
    local wdest="$BACKUP_ROOT/weekly/$slug/$week"
    rm -rf "$wdest"
    mkdir -p "$(dirname "$wdest")"
    cp -a "$dest" "$wdest"
    echo "weekly $slug $week"
  fi
  # rotate
  python3 - "$BACKUP_ROOT" "$slug" << 'PY'
import sys, shutil
from pathlib import Path
root, slug = Path(sys.argv[1]), sys.argv[2]
for kind, keep in (("daily", 14), ("weekly", 8)):
    base = root / kind / slug
    if not base.exists():
        continue
    dirs = sorted([p for p in base.iterdir() if p.is_dir()], key=lambda p: p.name)
    for extra in dirs[:-keep]:
        shutil.rmtree(extra)
        print(f"rotated {kind} {slug} removed {extra.name}")
PY
}

count=0
for inst in "$DATA_ROOT"/*/instance.json; do
  [ -f "$inst" ] || continue
  slug=$(python3 -c "import json,sys; print(json.load(open(sys.argv[1])).get('slug',''))" "$inst")
  if [ -n "$ONLY_SLUG" ] && [ "$slug" != "$ONLY_SLUG" ]; then
    continue
  fi
  backup_one "$inst"
  count=$((count + 1))
done
if [ "$count" -eq 0 ]; then
  echo "No instances backed up" >&2
  exit 1
fi
echo "NIGHTLY_BACKUP_OK count=$count day=$day"
