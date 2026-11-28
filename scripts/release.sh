#!/usr/bin/env bash
# Local LodgeWare release gates. Does not push git, create a GitHub release,
# or push a container image.
set -euo pipefail

usage() {
  cat <<'EOF'
Usage: scripts/release.sh --version X.Y.Z [--dry-run] [--skip-docker]

Runs lint, typecheck, tests, a secret scan, and a production build.
Creates an annotated git tag vX.Y.Z unless --dry-run is set.
Never pushes to a remote or to a container registry.
EOF
  exit 2
}

VERSION=""
DRY_RUN=0
SKIP_DOCKER=0
while [ $# -gt 0 ]; do
  case "$1" in
    --version) VERSION="${2:-}"; shift ;;
    --dry-run) DRY_RUN=1 ;;
    --skip-docker) SKIP_DOCKER=1 ;;
    -h|--help) usage ;;
    *) echo "Unknown argument: $1" >&2; usage ;;
  esac
  shift
done

if [ -z "$VERSION" ]; then
  usage
fi
if ! [[ "$VERSION" =~ ^[0-9]+\.[0-9]+\.[0-9]+([.-][A-Za-z0-9.]+)?$ ]]; then
  echo "Version must look like 0.8.0 (optional pre-release suffix allowed)." >&2
  exit 2
fi

TAG="v$VERSION"
ROOT=$(cd "$(dirname "$0")/.." && pwd)
cd "$ROOT"

echo "== LodgeWare release $TAG =="
if [ "$DRY_RUN" -eq 1 ]; then
  echo "(dry run: no tag will be created)"
fi

if [ ! -f package.json ] || [ ! -f apps/web/package.json ]; then
  echo "Run this from a LodgeWare checkout." >&2
  exit 1
fi

root_ver=$(python3 -c "import json; print(json.load(open('package.json'))['version'])")
web_ver=$(python3 -c "import json; print(json.load(open('apps/web/package.json'))['version'])")
if [ "$root_ver" != "$VERSION" ] || [ "$web_ver" != "$VERSION" ]; then
  echo "package.json versions are root=$root_ver web=$web_ver, expected $VERSION." >&2
  exit 1
fi

if ! grep -qE "^## v?${VERSION}( |$)" CHANGELOG.md; then
  echo "CHANGELOG.md has no heading for $VERSION." >&2
  exit 1
fi

if [ -d .git ]; then
  if [ -n "$(git status --porcelain)" ]; then
    echo "Working tree is not clean. Commit or stash first (or --dry-run after cleaning)." >&2
    if [ "$DRY_RUN" -eq 0 ]; then
      git status -sb
      exit 1
    else
      echo "(dry run continues despite a dirty tree)"
    fi
  fi
fi

echo "== npm ci, lint, typecheck, test =="
( cd apps/web && npm ci && npm run lint && npm run typecheck && npm test )

echo "== secret scan (counts and paths only; values are not printed) =="
SCAN_FAIL=0
if command -v gitleaks >/dev/null 2>&1; then
  if ! gitleaks detect --source "$ROOT" --no-git --redact --exit-code 1; then
    echo "gitleaks reported findings." >&2
    SCAN_FAIL=1
  else
    echo "gitleaks: no findings"
  fi
else
  echo "gitleaks is not installed; skipping that scanner. Install it for a full release scan."
fi

if [ -x scripts/check-private.sh ]; then
  echo "== private-term scan (hashed denylist; names are not printed) =="
  if ! bash scripts/check-private.sh; then
    SCAN_FAIL=1
  fi
fi

# Known names: print file:count only.
python3 - "$ROOT" <<'PY'
import re, sys
from pathlib import Path
root = Path(sys.argv[1])
skip = {".git", "node_modules", ".next", "coverage", "dist", "build", "out"}
patterns = {
    "XAI_API_KEY": re.compile(r"XAI_API_KEY"),
    "LINODE_TOKEN": re.compile(r"LINODE_TOKEN"),
    "STRIPE": re.compile(r"STRIPE"),
    "NEXTAUTH_SECRET": re.compile(r"NEXTAUTH_SECRET"),
    "password_assignment": re.compile(r"(PASSWORD|password)\s*[:=]"),
}
# Allowed documentation / placeholder files
allow = {
    "NEXTAUTH_SECRET": re.compile(r"(\.env\.example|README|CHANGELOG|SECURITY|RELEASE|docs/|deploy/|apps/web/README|package\.json|scripts/release)"),
}
counts = {k: {} for k in patterns}
for path in root.rglob("*"):
    if not path.is_file():
        continue
    if any(part in skip for part in path.parts):
        continue
    # skip binary
    try:
        data = path.read_text(encoding="utf-8", errors="strict")
    except Exception:
        continue
    rel = str(path.relative_to(root))
    for name, rx in patterns.items():
        n = len(rx.findall(data))
        if n:
            counts[name][rel] = n
print("Known-name grep (file:count, values not shown):")
for name, files in counts.items():
    total = sum(files.values())
    print(f"  {name}: {total} hits in {len(files)} files")
    for rel, n in sorted(files.items(), key=lambda kv: -kv[1])[:15]:
        print(f"    {n} {rel}")
# Fail if .env or db or pem sneaks in
bad = []
for path in root.rglob("*"):
    if not path.is_file():
        continue
    if any(part in skip for part in path.parts):
        continue
    name = path.name
    if name == ".env" or (name.startswith(".env.") and name != ".env.example"):
        bad.append(str(path.relative_to(root)))
    if name.endswith((".db", ".pem", ".key")) and "node_modules" not in path.parts:
        bad.append(str(path.relative_to(root)))
if bad:
    print("FAIL: blocked file names present:", *bad, sep="\n  ")
    sys.exit(1)
PY

if [ "$SCAN_FAIL" -ne 0 ]; then
  echo "Secret scan failed. Not tagging." >&2
  exit 1
fi

echo "== production build =="
( cd apps/web && npm run build )

if [ "$SKIP_DOCKER" -eq 0 ] && command -v docker >/dev/null 2>&1; then
  echo "== docker build (local tags only, not pushed) =="
  owner="${GHCR_OWNER:-OWNER}"
  docker build -t "lodgeware:$TAG" -t "ghcr.io/${owner}/lodgeware:$TAG" "$ROOT"
  echo "Built lodgeware:$TAG (not pushed)"
else
  echo "== docker build skipped (no docker, or --skip-docker) =="
fi

if [ "$DRY_RUN" -eq 1 ]; then
  echo "Dry run finished for $TAG. No tag created."
  exit 0
fi

if [ ! -d .git ]; then
  echo "Not a git repository; skipping tag." >&2
  exit 0
fi

if git rev-parse "$TAG" >/dev/null 2>&1; then
  echo "Tag $TAG already exists. Not moving it."
  exit 0
fi

git tag -a "$TAG" -m "LodgeWare $TAG"
echo "Created annotated tag $TAG. Review, then push only with explicit approval."
