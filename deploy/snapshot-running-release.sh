#!/bin/bash
# Copy the currently running codebase (including .next and node_modules)
# into /opt/lodgeware/releases/<name> so a later rollback has a
# complete build. Does not restart anything and does not write into the
# live tree. Usage: deploy/snapshot-running-release.sh <name>
set -euo pipefail

NAME="${1:-}"
if [ -z "$NAME" ]; then
  echo "Usage: $0 <release-name>" >&2
  exit 2
fi
case "$NAME" in
  */*|*..*) echo "invalid release name" >&2; exit 2 ;;
esac
if printf '%s' "$NAME" | grep -q '[[:space:]]'; then
  echo "invalid release name" >&2
  exit 2
fi

SRC=/opt/lodgeware
DEST=/opt/lodgeware/releases/$NAME
if [ -d "$DEST/apps/web/.next" ]; then
  echo "already exists: $DEST"
  exit 0
fi
if [ ! -f "$SRC/apps/web/.next/BUILD_ID" ]; then
  echo "live tree has no production build at $SRC/apps/web/.next" >&2
  exit 1
fi
install -d -m 755 /opt/lodgeware/releases
STAGE="$DEST.snap.$$"
rm -rf "$STAGE"
rsync -a \
  --exclude '.git/' \
  --exclude '**/.env' \
  --exclude '**/.env.*' \
  --exclude 'bootstrap-pass.txt' \
  --exclude '._*' \
  --exclude '.DS_Store' \
  "$SRC/" "$STAGE/"
if [ ! -f "$STAGE/apps/web/.next/BUILD_ID" ]; then
  echo "snapshot missing BUILD_ID" >&2
  rm -rf "$STAGE"
  exit 1
fi
if getent group lodgeware >/dev/null; then
  chown -R root:lodgeware "$STAGE"
fi
chmod -R a+rX,go-w "$STAGE"
mv "$STAGE" "$DEST"
echo "SNAPSHOT_OK $DEST"
