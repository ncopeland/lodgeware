#!/bin/bash
# Create the per-instance system user and tighten data-dir permissions.
# Usage: deploy/harden-instance.sh --slug SLUG
# Does not restart the unit. Safe to re-run.
# Never follows data/current into a release tree.
set -euo pipefail

SLUG=""
if [ "${1:-}" = "--slug" ]; then
  SLUG="${2:-}"
fi
if [ -z "$SLUG" ]; then
  echo "Usage: $0 --slug SLUG" >&2
  exit 2
fi

DATA="/opt/lodgeware/data/$SLUG"
USER="lodgeware-$SLUG"
if [ ! -d "$DATA" ]; then
  echo "No data dir $DATA" >&2
  exit 1
fi

if ! getent group lodgeware >/dev/null; then
  groupadd --system lodgeware
  echo "created group lodgeware"
fi

if ! getent passwd "$USER" >/dev/null; then
  useradd --system --home-dir "$DATA" --shell /usr/sbin/nologin \
    --gid lodgeware --comment "LodgeWare instance $SLUG" "$USER"
  echo "created user $USER"
fi

install -d -o "$USER" -g lodgeware -m 700 "$DATA/next-cache" "$DATA/uploads"
chown "$USER:lodgeware" "$DATA"
chmod 700 "$DATA"

# Own everything in the data dir except the 'current' release symlink
# (that pointer must not be followed into /opt/lodgeware/releases).
find "$DATA" -mindepth 1 -maxdepth 1 ! -name current -exec chown -R "$USER:lodgeware" {} +
if [ -L "$DATA/current" ]; then
  chown -h "$USER:lodgeware" "$DATA/current" || true
elif [ -e "$DATA/current" ]; then
  echo "REFUSING: $DATA/current exists and is not a symlink" >&2
  exit 1
fi

if [ -f "$DATA/.env" ]; then
  chmod 600 "$DATA/.env"
  chown "$USER:lodgeware" "$DATA/.env"
fi
if [ -f "$DATA/dev.db" ]; then
  chmod 600 "$DATA/dev.db"
  chown "$USER:lodgeware" "$DATA/dev.db"
fi
for suf in -wal -shm -journal; do
  if [ -f "$DATA/dev.db$suf" ]; then
    chown "$USER:lodgeware" "$DATA/dev.db$suf"
    chmod 600 "$DATA/dev.db$suf"
  fi
done

# systemd EnvironmentFile overrides Environment=, so the .env itself must
# point LODGEWARE_ROOT at the active release link. Only rewrite once the
# current symlink exists, so a crash-restart of the old unit cannot point
# at a missing tree. Values are never printed.
if [ -L "$DATA/current" ] && [ -f "$DATA/.env" ]; then
  python3 - "$DATA/.env" "$DATA/current" << 'PY2'
import sys
from pathlib import Path
envp, root = Path(sys.argv[1]), sys.argv[2]
lines = envp.read_text().splitlines()
out, seen = [], False
for line in lines:
    if line.startswith("LODGEWARE_ROOT="):
        out.append(f"LODGEWARE_ROOT={root}")
        seen = True
    else:
        out.append(line)
if not seen:
    out.append(f"LODGEWARE_ROOT={root}")
envp.write_text("\n".join(out) + "\n")
print("env LODGEWARE_ROOT -> data/current")
PY2
  chmod 600 "$DATA/.env"
  chown "$USER:lodgeware" "$DATA/.env"
fi
echo "HARDENED slug=$SLUG user=$USER"
