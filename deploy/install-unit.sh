#!/bin/bash
# Render and install a sandboxed systemd unit for one lodge.
# Usage: deploy/install-unit.sh --slug SLUG --port PORT --unit UNIT --description TEXT
# Backs up an existing unit first. Does not start or restart the service.
set -euo pipefail

ROOT=/opt/lodgeware
# Prefer the template from the git repo (this tree when run from a release).
SCRIPT_DIR=$(cd "$(dirname "$0")" && pwd)
TEMPLATE="$SCRIPT_DIR/lodgeware.service.tmpl"
if [ ! -f "$TEMPLATE" ]; then
  TEMPLATE="$ROOT/deploy/lodgeware.service.tmpl"
fi

SLUG=""; PORT=""; UNIT=""; DESCRIPTION=""
while [ $# -gt 0 ]; do
  case "$1" in
    --slug) SLUG="${2:-}"; shift ;;
    --port) PORT="${2:-}"; shift ;;
    --unit) UNIT="${2:-}"; shift ;;
    --description) DESCRIPTION="${2:-}"; shift ;;
    *) echo "Unknown argument: $1" >&2; exit 2 ;;
  esac
  shift
done
if [ -z "$SLUG" ] || [ -z "$PORT" ] || [ -z "$UNIT" ]; then
  echo "Usage: $0 --slug SLUG --port PORT --unit UNIT [--description TEXT]" >&2
  exit 2
fi
DATA="/opt/lodgeware/data/$SLUG"
USER="lodgeware-$SLUG"
[ -n "$DESCRIPTION" ] || DESCRIPTION="LodgeWare ($SLUG)"
[ -f "$TEMPLATE" ] || { echo "Missing template $TEMPLATE" >&2; exit 1; }

dest="/etc/systemd/system/$UNIT"
ts=$(date +%Y%m%d-%H%M%S)
if [ -f "$dest" ]; then
  mkdir -p /opt/lodgeware/backups/units
  cp -a "$dest" "/opt/lodgeware/backups/units/${UNIT}.before-harden-$ts"
fi

# envsubst-like replace without printing secrets
python3 - "$TEMPLATE" "$dest" "$SLUG" "$PORT" "$UNIT" "$DESCRIPTION" "$USER" "$DATA" << 'PY'
import sys
from pathlib import Path
template, dest, slug, port, unit, desc, user, data = sys.argv[1:]
text = Path(template).read_text()
repl = {
    "@DESCRIPTION@": desc,
    "@USER@": user,
    "@GROUP@": "lodgeware",
    "@DATA@": data,
    "@PORT@": port,
    "@SLUG@": slug,
    "@UNIT@": unit,
}
for k, v in repl.items():
    text = text.replace(k, v)
Path(dest).write_text(text)
print(f"installed {dest}")
PY
chmod 644 "$dest"
systemctl daemon-reload
echo "UNIT_INSTALLED $UNIT (not started)"
