#!/bin/bash
# Verify per-instance secrets without printing values.
# Usage: deploy/check-secrets.sh [--slug SLUG]
# Exits 1 if NEXTAUTH_SECRET is missing, too short, or shared across lodges,
# or if any other non-empty secret-looking value is copied between lodges.
set -euo pipefail

DATA_ROOT=${LODGEWARE_DATA_ROOT:-/opt/lodgeware/data}
ONLY_SLUG=""
if [ "${1:-}" = "--slug" ]; then
  ONLY_SLUG="${2:-}"
fi

python3 - "$DATA_ROOT" "$ONLY_SLUG" << 'PY'
import hashlib, re, sys
from pathlib import Path

data_root = Path(sys.argv[1])
only = sys.argv[2].strip() if len(sys.argv) > 2 else ""
secret_key = re.compile(
    r"(SECRET|PASSWORD|API_KEY|_KEY|WEBHOOK|TOKEN|PRIVATE)$", re.I
)

def load_env(path: Path):
    out = {}
    for line in path.read_text().splitlines():
        if not line.strip() or line.strip().startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        out[k.strip()] = v.strip().strip('"').strip("'")
    return out

instances = []
for inst in sorted(data_root.glob("*/instance.json")):
    slug = inst.parent.name
    if only and slug != only:
        continue
    envp = inst.parent / ".env"
    if not envp.exists():
        print(f"FAIL {slug}: missing .env")
        sys.exit(1)
    instances.append((slug, load_env(envp)))

if not instances:
    print("FAIL: no instances found")
    sys.exit(1)

# NEXTAUTH_SECRET must exist, be long enough, and be unique.
hashes = {}
failed = False
for slug, env in instances:
    secret = env.get("NEXTAUTH_SECRET") or ""
    if not secret:
        print(f"FAIL {slug}: NEXTAUTH_SECRET is missing")
        failed = True
        continue
    if len(secret) < 32:
        print(f"FAIL {slug}: NEXTAUTH_SECRET is too short")
        failed = True
        continue
    digest = hashlib.sha256(secret.encode()).hexdigest()
    hashes[slug] = digest
    print(f"ok {slug}: NEXTAUTH_SECRET present len={len(secret)} sha256_16={digest[:16]}")

seen = {}
for slug, digest in hashes.items():
    if digest in seen:
        print(f"FAIL: {slug} and {seen[digest]} share a NEXTAUTH_SECRET")
        failed = True
    else:
        seen[digest] = slug

# Cross-lodge copy check for other non-empty secret-like values.
other = {}
for slug, env in instances:
    for k, v in env.items():
        if k == "NEXTAUTH_SECRET" or not v:
            continue
        if not secret_key.search(k):
            continue
        digest = hashlib.sha256(f"{k}={v}".encode()).hexdigest()
        other.setdefault((k, digest), []).append(slug)

for (k, _digest), slugs in other.items():
    uniq = sorted(set(slugs))
    if len(uniq) > 1:
        print(f"FAIL: {', '.join(uniq)} share the same value for {k}")
        failed = True

if failed:
    sys.exit(1)
print("SECRETS_OK")
PY
