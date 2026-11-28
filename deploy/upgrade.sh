#!/bin/bash
# Upgrade LodgeWare instances from a built release directory.
#
# Usage:
#   deploy/upgrade.sh --all [--ref GIT_REF]
#   deploy/upgrade.sh --slug SLUG [--ref GIT_REF]
#   deploy/upgrade.sh --slug SLUG --test-rollback
#   deploy/upgrade.sh --slug SLUG --ref GIT_REF --no-build
#
# Builds in $LODGEWARE_RELEASES/<tag-or-sha> (never in the live running
# tree). After a successful build and deploy/release-check.sh, each
# selected instance's $LODGEWARE_DATA_ROOT/<slug>/current symlink is
# flipped and that unit is restarted. A failed build cannot wipe a
# running .next. Other lodges stay on their previous release until they
# are upgraded. Set LODGEWARE_UPGRADE_LAST to restart a primary instance
# after the others.
set -euo pipefail

REPO=${LODGEWARE_REPO:-/opt/lodgeware}
RELEASES=${LODGEWARE_RELEASES:-/opt/lodgeware/releases}
DATA_ROOT=${LODGEWARE_DATA_ROOT:-/opt/lodgeware/data}
BACKUP_ROOT=${LODGEWARE_BACKUP_ROOT:-/opt/lodgeware/backups}
# Optional: slug restarted last (empty = alphabetical among remaining).
UPGRADE_FIRST=${LODGEWARE_UPGRADE_FIRST:-}
UPGRADE_LAST=${LODGEWARE_UPGRADE_LAST:-}
# Optional systemd unit that test-rollback must not restart (sibling guard).
PROTECTED_UNIT=${LODGEWARE_PROTECTED_UNIT:-}

ALL=0
NO_BUILD=0
TEST_ROLLBACK=0
REF=""
ONLY_SLUG=""
while [ $# -gt 0 ]; do
  case "$1" in
    --all) ALL=1 ;;
    --no-build) NO_BUILD=1 ;;
    --test-rollback) TEST_ROLLBACK=1 ;;
    --ref) REF="${2:-}"; shift ;;
    --slug) ONLY_SLUG="${2:-}"; shift ;;
    -h|--help)
      sed -n '2,20p' "$0"
      exit 0
      ;;
    *) echo "Unknown argument: $1" >&2; exit 2 ;;
  esac
  shift
done

if [ "$TEST_ROLLBACK" -eq 1 ]; then
  if [ -z "$ONLY_SLUG" ] || [ "$ALL" -eq 1 ]; then
    echo "--test-rollback requires --slug and cannot be used with --all" >&2
    exit 2
  fi
  if [ -n "$UPGRADE_LAST" ] && [ "$ONLY_SLUG" = "$UPGRADE_LAST" ]; then
    echo "--test-rollback refuses to target the primary instance ($UPGRADE_LAST)" >&2
    exit 2
  fi
fi

if [ "$ALL" -eq 0 ] && [ -z "$ONLY_SLUG" ]; then
  echo "Usage: $0 --all | --slug SLUG [--ref GIT_REF] [--no-build] [--test-rollback]" >&2
  exit 2
fi

ts=$(date +%Y%m%d-%H%M%S)
RUN_DIR="$BACKUP_ROOT/upgrade-$ts"
mkdir -p "$RUN_DIR"
chmod 700 "$RUN_DIR"
echo "UPGRADE_RUN=$RUN_DIR"

list_instances() {
  local f slug
  for f in "$DATA_ROOT"/*/instance.json; do
    [ -f "$f" ] || continue
    slug=$(python3 -c "import json,sys; print(json.load(open(sys.argv[1])).get('slug',''))" "$f")
    [ -n "$slug" ] || continue
    if [ -n "$ONLY_SLUG" ] && [ "$slug" != "$ONLY_SLUG" ]; then
      continue
    fi
    printf '%s\n' "$f"
  done
}

# Restart order: optional first slug, then the rest, optional last slug.
sort_instances() {
  UPGRADE_FIRST="$UPGRADE_FIRST" UPGRADE_LAST="$UPGRADE_LAST" python3 - << 'PY' "$@"
import json, os, sys
from pathlib import Path

first = os.environ.get("UPGRADE_FIRST") or ""
last = os.environ.get("UPGRADE_LAST") or ""

def rank(path):
    slug = json.loads(Path(path).read_text()).get("slug", "")
    if first and slug == first:
        return (0, slug)
    if last and slug == last:
        return (2, slug)
    return (1, slug)

for p in sorted(sys.argv[1:], key=rank):
    print(p)
PY
}

INSTANCES=()
while IFS= read -r line; do
  INSTANCES+=("$line")
done < <(list_instances)

if [ "${#INSTANCES[@]}" -eq 0 ]; then
  echo "No instances found under $DATA_ROOT (looking for */instance.json)." >&2
  exit 1
fi

# shellcheck disable=SC2068
mapfile -t INSTANCES < <(sort_instances "${INSTANCES[@]}")

slug_of() {
  python3 -c "import json,sys; print(json.load(open(sys.argv[1]))['slug'])" "$1"
}
unit_of() {
  python3 -c "import json,sys; print(json.load(open(sys.argv[1])).get('unit',''))" "$1"
}
port_of() {
  python3 -c "import json,sys; print(json.load(open(sys.argv[1])).get('port',''))" "$1"
}
health_of() {
  python3 -c "import json,sys; print(json.load(open(sys.argv[1])).get('health','') or '')" "$1"
}

current_target() {
  local data="$DATA_ROOT/$1"
  if [ -L "$data/current" ]; then
    readlink -f "$data/current" || readlink "$data/current"
  fi
}

atomic_symlink() {
  local target="$1" link="$2"
  local tmp="$link.new.$$"
  ln -sfn "$target" "$tmp"
  mv -Tf "$tmp" "$link"
}

health_wait() {
  local health="$1" tries="${2:-25}"
  local i=0 code=""
  while [ "$i" -lt "$tries" ]; do
    i=$((i + 1))
    code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 8 "$health" || true)
    if [ "$code" = "200" ]; then
      return 0
    fi
    sleep 1
  done
  echo "$code"
  return 1
}

backup_instance() {
  python3 - "$1" "$RUN_DIR" << 'PY'
import json, os, shutil, sys
from pathlib import Path

inst_path, run_dir = sys.argv[1], Path(sys.argv[2])
meta = json.loads(Path(inst_path).read_text())
slug = meta["slug"]
data_dir = Path(inst_path).parent
env_file = data_dir / ".env"
env = {}
if env_file.exists():
    for line in env_file.read_text().splitlines():
        if not line.strip() or line.strip().startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        env[k] = v.strip().strip('"').strip("'")
db = Path(meta.get("database") or env.get("DATABASE_URL", "").replace("file:", ""))
uploads = Path(meta.get("uploads") or env.get("UPLOAD_DIR") or (data_dir / "uploads"))
tenant = Path(meta.get("tenant") or (data_dir / "tenant.json"))
bak = run_dir / slug
bak.mkdir(parents=True, exist_ok=True)
os.chmod(bak, 0o700)
if db.exists():
    shutil.copy2(db, bak / "dev.db")
    for suf in ("-wal", "-shm", "-journal"):
        p = Path(str(db) + suf)
        if p.exists():
            shutil.copy2(p, bak / p.name)
if uploads.exists():
    shutil.copytree(uploads, bak / "uploads", dirs_exist_ok=True)
if tenant.exists():
    shutil.copy2(tenant, bak / "tenant.json")
if env_file.exists():
    shutil.copy2(env_file, bak / "env")
    os.chmod(bak / "env", 0o600)
prev = None
cur = data_dir / "current"
if cur.is_symlink():
    prev = str(cur.readlink())
elif cur.exists():
    prev = str(cur)
if prev:
    (bak / "previous-release").write_text(prev + "\n")
print(f"backed up {slug} (db={'yes' if db.exists() else 'no'}, uploads={'yes' if uploads.exists() else 'no'})")
PY
}

migrate_instance() {
  python3 - "$1" "$2" << 'PY'
import json, os, subprocess, sys
from pathlib import Path

inst_path, web = sys.argv[1], Path(sys.argv[2])
meta = json.loads(Path(inst_path).read_text())
slug = meta["slug"]
data_dir = Path(inst_path).parent
env_file = data_dir / ".env"
env = {}
if env_file.exists():
    for line in env_file.read_text().splitlines():
        if not line.strip() or line.strip().startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        env[k] = v.strip().strip('"').strip("'")
db = Path(meta.get("database") or env.get("DATABASE_URL", "").replace("file:", ""))
db_url = env.get("DATABASE_URL") or (f"file:{db}" if db else "")
if not db_url:
    raise SystemExit(f"no DATABASE_URL for {slug}")
r = subprocess.run(
    ["npx", "prisma", "migrate", "deploy"],
    cwd=str(web),
    env={**os.environ, "DATABASE_URL": db_url, "NODE_ENV": "production"},
    check=False,
)
if r.returncode != 0:
    raise SystemExit(f"prisma migrate deploy failed for {slug}")
print(f"migrated {slug}")
PY
}

restore_instance_files() {
  python3 - "$1" "$RUN_DIR" << 'PY'
import json, os, shutil, sys
from pathlib import Path

inst_path, run_dir = sys.argv[1], Path(sys.argv[2])
meta = json.loads(Path(inst_path).read_text())
slug = meta["slug"]
data_dir = Path(inst_path).parent
bak = run_dir / slug
if not bak.exists():
    print(f"no backup dir for {slug}; skipped file restore")
    raise SystemExit(0)
env = {}
env_file = data_dir / ".env"
if env_file.exists():
    for line in env_file.read_text().splitlines():
        if not line.strip() or line.strip().startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        env[k] = v.strip().strip('"').strip("'")
db = Path(meta.get("database") or env.get("DATABASE_URL", "").replace("file:", ""))
uploads = Path(meta.get("uploads") or env.get("UPLOAD_DIR") or (data_dir / "uploads"))
tenant = Path(meta.get("tenant") or (data_dir / "tenant.json"))
if (bak / "dev.db").exists() and db:
    shutil.copy2(bak / "dev.db", db)
    # restore sidecars if we saved them; otherwise drop stale wal
    for suf in ("-wal", "-shm", "-journal"):
        src = bak / ("dev.db" + suf)
        dst = Path(str(db) + suf)
        if src.exists():
            shutil.copy2(src, dst)
        elif dst.exists():
            dst.unlink()
if (bak / "uploads").exists() and uploads:
    if uploads.exists():
        shutil.rmtree(uploads)
    shutil.copytree(bak / "uploads", uploads)
if (bak / "tenant.json").exists():
    shutil.copy2(bak / "tenant.json", tenant)
if (bak / "env").exists() and env_file.exists():
    shutil.copy2(bak / "env", env_file)
    os.chmod(env_file, 0o600)
print(f"restored files for {slug}")
PY
}

rollback() {
  local reason="${1:-unknown failure}"
  echo "ROLLBACK: $reason" >&2
  local inst slug unit data prev bak
  for inst in "${INSTANCES[@]}"; do
    slug=$(slug_of "$inst")
    unit=$(unit_of "$inst")
    data="$DATA_ROOT/$slug"
    bak="$RUN_DIR/$slug"
    prev=""
    if [ -f "$bak/previous-release" ]; then
      prev=$(tr -d '\n' < "$bak/previous-release")
    fi
    if [ -n "$prev" ] && [ -d "$prev" ]; then
      atomic_symlink "$prev" "$data/current"
      echo "restored $slug current -> $prev"
    fi
    restore_instance_files "$inst" || true
    if [ -n "$unit" ]; then
      if [ -f "$bak/unit" ]; then
        cp -a "$bak/unit" "/etc/systemd/system/$unit"
        systemctl daemon-reload
        echo "restored $slug unit from backup"
      fi
      systemctl restart "$unit" || true
      local health
      health=$(health_of "$inst")
      if [ -z "$health" ]; then
        local port
        port=$(port_of "$inst")
        [ -n "$port" ] && health="http://127.0.0.1:${port}/"
      fi
      if [ -n "$health" ]; then
        if health_wait "$health" 25; then
          echo "rollback healthy $slug $health"
        else
          echo "WARN: rollback health check failed for $slug" >&2
        fi
      fi
    fi
  done
  echo "Rollback finished. Backups are in $RUN_DIR" >&2
  exit 1
}

resolve_release_name() {
  local sha="$1"
  local name
  name=$(git -C "$REPO" describe --tags --exact-match "$sha" 2>/dev/null || true)
  if [ -n "$name" ]; then
    printf '%s\n' "$name"
  else
    printf '%s\n' "$sha"
  fi
}

build_release() {
  local sha="$1"
  local name="$2"
  local dest="$RELEASES/$name"
  if [ "$NO_BUILD" -eq 1 ]; then
    if [ -f "$dest/apps/web/.next/BUILD_ID" ]; then
      echo "using existing release $dest (--no-build)"
      printf '%s\n' "$dest" > "$RUN_DIR/release-dir"
      return 0
    fi
    echo " --no-build but $dest has no production build" >&2
    exit 1
  fi
  if [ -f "$dest/apps/web/.next/BUILD_ID" ]; then
    echo "release already built: $dest"
    printf '%s\n' "$dest" > "$RUN_DIR/release-dir"
    return 0
  fi
  install -d -m 755 "$RELEASES"
  local staged="$RELEASES/$name.building.$$"
  rm -rf "$staged"
  echo "cloning $sha into $staged"
  git clone --quiet --shared "$REPO" "$staged"
  git -C "$staged" checkout --quiet --detach "$sha"
  find "$staged" -name '._*' -delete
  echo "building $name in $staged (live tree untouched)"
  (
    cd "$staged/apps/web"
    npm ci
    npx prisma generate
    npm run build
    mkdir -p .next/cache
  ) || { rm -rf "$staged"; return 1; }
  local checker="$staged/deploy/release-check.sh"
  if [ ! -x "$checker" ]; then
    checker="$REPO/deploy/release-check.sh"
  fi
  if [ -x "$checker" ]; then
    "$checker" "$staged" || { rm -rf "$staged"; return 1; }
  else
    [ -f "$staged/apps/web/.next/BUILD_ID" ] || { rm -rf "$staged"; return 1; }
  fi
  if getent group lodgeware >/dev/null; then
    chown -R root:lodgeware "$staged"
  else
    chown -R root:root "$staged"
  fi
  chmod -R a+rX,go-w "$staged"
  if [ -e "$dest" ]; then
    rm -rf "$dest"
  fi
  mv "$staged" "$dest"
  echo "RELEASE_BUILT $dest"
  printf '%s\n' "$dest" > "$RUN_DIR/release-dir"
}

describe_unit() {
  echo "LodgeWare ($1)"
}

install_runtime() {
  local inst="$1"
  local slug unit port dest bak
  slug=$(slug_of "$inst")
  unit=$(unit_of "$inst")
  port=$(port_of "$inst")
  dest="/etc/systemd/system/$unit"
  bak="$RUN_DIR/$slug"
  mkdir -p "$bak"
  if [ -f "$dest" ] && [ ! -f "$bak/unit" ]; then
    cp -a "$dest" "$bak/unit"
  fi
  # Check each step explicitly: `fn || rollback` disables set -e inside fn.
  if ! "$REPO/deploy/harden-instance.sh" --slug "$slug"; then
    return 1
  fi
  if ! "$REPO/deploy/install-unit.sh" \
    --slug "$slug" \
    --port "$port" \
    --unit "$unit" \
    --description "$(describe_unit "$slug")"; then
    return 1
  fi
}

flip_and_restart() {
  local inst="$1" release="$2"
  local slug unit health port data
  slug=$(slug_of "$inst")
  unit=$(unit_of "$inst")
  data="$DATA_ROOT/$slug"
  health=$(health_of "$inst")
  port=$(port_of "$inst")
  if [ -z "$health" ] && [ -n "$port" ]; then
    health="http://127.0.0.1:${port}/"
  fi
  atomic_symlink "$release" "$data/current"
  echo "flipped $slug current -> $release"
  if [ -z "$unit" ]; then
    echo "WARN: $slug has no systemd unit; skipped restart"
    return 0
  fi
  systemctl restart "$unit" || rollback "failed to restart $unit"
  if [ -z "$health" ]; then
    echo "WARN: $slug has no health URL"
    return 0
  fi
  if health_wait "$health" 25; then
    echo "healthy $slug $health"
    if [ -x "$REPO/deploy/smoke-instance.sh" ]; then
      "$REPO/deploy/smoke-instance.sh" --slug "$slug" || rollback "smoke test failed for $slug"
    fi
  else
    local last
    last=$(curl -s -o /dev/null -w '%{http_code}' --max-time 8 "$health" || true)
    rollback "health check failed for $slug at $health (last code=${last:-none})"
  fi
}

# ---------- test-rollback (not the primary/last instance) ----------
if [ "$TEST_ROLLBACK" -eq 1 ]; then
  inst="${INSTANCES[0]}"
  slug=$(slug_of "$inst")
  data="$DATA_ROOT/$slug"
  health=$(health_of "$inst")
  port=$(port_of "$inst")
  [ -n "$health" ] || health="http://127.0.0.1:${port}/"
  prev=$(current_target "$slug")
  if [ -z "$prev" ] || [ ! -f "$prev/apps/web/.next/BUILD_ID" ]; then
    echo "test-rollback requires $data/current to point at a built release" >&2
    exit 1
  fi
  protected_pid=""
  if [ -n "$PROTECTED_UNIT" ] && systemctl is-active --quiet "$PROTECTED_UNIT"; then
    protected_pid=$(systemctl show -p MainPID --value "$PROTECTED_UNIT")
  fi
  echo "TEST_ROLLBACK slug=$slug previous=$prev protected_unit=${PROTECTED_UNIT:-none} pid=${protected_pid:-none}"

  echo "--- pre-switch: forced release-check failure must not flip or restart ---"
  if LODGEWARE_FORCE_CHECK_FAIL=1 "$REPO/deploy/release-check.sh" "$prev"; then
    echo "FAIL: forced release-check succeeded" >&2
    exit 1
  fi
  now=$(current_target "$slug")
  if [ "$now" != "$prev" ]; then
    echo "FAIL: symlink changed after a failed check" >&2
    exit 1
  fi
  if ! health_wait "$health" 5; then
    echo "FAIL: $slug is not healthy after a failed check (no restart should have happened)" >&2
    exit 1
  fi
  if [ -n "$protected_pid" ]; then
    apid=$(systemctl show -p MainPID --value "$PROTECTED_UNIT")
    if [ "$apid" != "$protected_pid" ]; then
      echo "FAIL: protected unit $PROTECTED_UNIT was restarted during a failed check" >&2
      exit 1
    fi
  fi
  echo "PASS: failed release-check left $slug on $prev and did not restart a protected unit"

  echo "--- post-switch: broken release must roll back automatically ---"
  # Reuse the real rollback() path by flipping to a probe release that cannot start.
  probe="$RELEASES/rollback-probe-$ts"
  rm -rf "$probe"
  mkdir -p "$probe/apps/web/.next" "$probe/apps/web/node_modules/next/dist/bin"
  echo "probe" > "$probe/apps/web/.next/BUILD_ID"
  printf '#!/bin/sh\necho "rollback probe: refusing to start" >&2\nexit 1\n' > "$probe/apps/web/node_modules/next/dist/bin/next"
  chmod 755 "$probe/apps/web/node_modules/next/dist/bin/next"
  mkdir -p "$RUN_DIR/$slug"
  backup_instance "$inst"
  echo "$prev" > "$RUN_DIR/$slug/previous-release"
  # flip_and_restart -> rollback exits 1; run in a subshell so we can verify.
  set +e
  ( flip_and_restart "$inst" "$probe" )
  rc=$?
  set -e
  if [ "$rc" -eq 0 ]; then
    echo "FAIL: broken release was reported healthy" >&2
    atomic_symlink "$prev" "$data/current"
    systemctl restart "$(unit_of "$inst")" || true
    rm -rf "$probe"
    exit 1
  fi
  # rollback() exits 1 after restoring. Verify state.
  now=$(current_target "$slug")
  if [ "$now" != "$prev" ]; then
    echo "FAIL: current is $now, expected $prev after rollback" >&2
    atomic_symlink "$prev" "$data/current"
    systemctl restart "$(unit_of "$inst")" || true
    rm -rf "$probe"
    exit 1
  fi
  if ! health_wait "$health" 25; then
    echo "FAIL: $slug did not come back after rollback" >&2
    rm -rf "$probe"
    exit 1
  fi
  if [ -n "$protected_pid" ]; then
    apid=$(systemctl show -p MainPID --value "$PROTECTED_UNIT")
    if [ "$apid" != "$protected_pid" ]; then
      echo "FAIL: protected unit $PROTECTED_UNIT was restarted during test-rollback" >&2
      rm -rf "$probe"
      exit 1
    fi
  fi
  rm -rf "$probe"
  echo "PASS: broken release rolled $slug back to $prev; protected unit was not restarted"
  echo "TEST_ROLLBACK_OK slug=$slug"
  exit 0
fi

# ---------- normal upgrade ----------
if [ -x "$REPO/deploy/check-secrets.sh" ]; then
  if [ -n "$ONLY_SLUG" ]; then
    "$REPO/deploy/check-secrets.sh" --slug "$ONLY_SLUG" || exit 1
    # still report uniqueness against all lodges
    "$REPO/deploy/check-secrets.sh" || exit 1
  else
    "$REPO/deploy/check-secrets.sh" || exit 1
  fi
fi

cd "$REPO"
if [ -z "$REF" ]; then
  REF=$(git rev-parse --abbrev-ref HEAD)
  if [ "$REF" = "HEAD" ]; then
    REF=$(git rev-parse HEAD)
  fi
fi
SHA=$(git -C "$REPO" rev-parse --verify "${REF}^{commit}")
NAME=$(resolve_release_name "$SHA")
echo "REF=$REF SHA=$SHA RELEASE=$NAME"

if ! build_release "$SHA" "$NAME"; then
  echo "BUILD_FAILED: live instances were not modified" >&2
  exit 1
fi
RELEASE_DIR=$(cat "$RUN_DIR/release-dir")
WEB="$RELEASE_DIR/apps/web"

# Backup + migrate each selected instance (new prisma from the release).
for inst in "${INSTANCES[@]}"; do
  if ! backup_instance "$inst"; then rollback "backup failed"; fi
  if ! migrate_instance "$inst" "$WEB"; then rollback "backup/migrate failed"; fi
  if ! install_runtime "$inst"; then rollback "failed to install unit or harden $inst"; fi
done

# Flip symlink and restart one instance at a time (optional last slug at the end).
for inst in "${INSTANCES[@]}"; do
  flip_and_restart "$inst" "$RELEASE_DIR"
done

echo "UPGRADE_OK ts=$ts release=$NAME instances=${#INSTANCES[@]}"
