#!/bin/bash
# Post-build checks for a LodgeWare release tree. A failing check must
# block the symlink flip. Usage: deploy/release-check.sh /path/to/release
set -euo pipefail

RELEASE="${1:-}"
if [ -z "$RELEASE" ] || [ ! -d "$RELEASE" ]; then
  echo "Usage: $0 /path/to/release" >&2
  exit 2
fi
WEB="$RELEASE/apps/web"

if [ "${LODGEWARE_FORCE_CHECK_FAIL:-}" = "1" ]; then
  echo "FORCED release-check failure (LODGEWARE_FORCE_CHECK_FAIL=1)" >&2
  exit 1
fi

[ -f "$WEB/.next/BUILD_ID" ] || { echo "missing $WEB/.next/BUILD_ID" >&2; exit 1; }
[ -x /usr/bin/node ] || { echo "node missing" >&2; exit 1; }
[ -f "$WEB/node_modules/next/dist/bin/next" ] || {
  echo "missing next start binary" >&2
  exit 1
}
[ -f "$WEB/prisma/schema.prisma" ] || { echo "missing prisma schema" >&2; exit 1; }

# Optional unit tests (group 2 wires npm test here). Missing script is not a failure.
if [ -f "$WEB/package.json" ]; then
  if python3 -c "import json,sys; s=json.load(open(sys.argv[1])).get('scripts') or {}; sys.exit(0 if s.get('test') else 1)" "$WEB/package.json"; then
    (cd "$WEB" && npm test)
  fi
fi

echo "RELEASE_CHECK_OK $RELEASE"
