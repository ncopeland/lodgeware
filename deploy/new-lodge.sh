#!/bin/bash
# Stand up a new LodgeWare instance on this host (the app host).
#
# Usage:
#   deploy/new-lodge.sh --slug SLUG --name NAME --number NUM \
#     [--port auto|PORT] [--domain HOST] [--basic-auth USER] \
#     [--import archive.tgz] [--release TAG]
#
# Creates a data dir, unique secrets, SQLite database, systemd unit, admin
# password file, and optionally an edge Apache vhost + certbot. If you set
# LODGEWARE_EDGE_IP, the script checks that the domain already points at it
# and reminds you to add an A record if it does not. Never prints secrets.
# Never touches another lodge's data, unit, vhost, or DNS. Does not reboot the host.
#
# Layout: /opt/lodgeware/data/<slug>/{tenant.json,.env,dev.db,uploads,current}
# Admin password: /root/<slug>-admin.txt (mode 600)
set -euo pipefail
export COPYFILE_DISABLE=1

SCRIPT_DIR=$(cd "$(dirname "$0")" && pwd)
REPO_ROOT=$(cd "$SCRIPT_DIR/.." && pwd)
DATA_ROOT=${LODGEWARE_DATA_ROOT:-/opt/lodgeware/data}
RELEASES=${LODGEWARE_RELEASES:-/opt/lodgeware/releases}
EDGE_HOST=${LODGEWARE_EDGE_HOST:-}
EDGE_IP=${LODGEWARE_EDGE_IP:-}
APP_IP=${LODGEWARE_APP_IP:-127.0.0.1}

SLUG=""
NAME=""
NUMBER=""
PORT="auto"
DOMAIN=""
BASIC_AUTH_USER=""
IMPORT_ARCHIVE=""
RELEASE_TAG=""

usage() {
  sed -n '2,16p' "$0" | sed 's/^# \?//'
  exit 2
}

while [ $# -gt 0 ]; do
  case "$1" in
    --slug) SLUG="${2:-}"; shift ;;
    --name) NAME="${2:-}"; shift ;;
    --number) NUMBER="${2:-}"; shift ;;
    --port) PORT="${2:-}"; shift ;;
    --domain) DOMAIN="${2:-}"; shift ;;
    --basic-auth) BASIC_AUTH_USER="${2:-}"; shift ;;
    --import) IMPORT_ARCHIVE="${2:-}"; shift ;;
    --release) RELEASE_TAG="${2:-}"; shift ;;
    -h|--help) usage ;;
    *) echo "Unknown argument: $1" >&2; usage ;;
  esac
  shift
done

if [ -z "$SLUG" ] || [ -z "$NAME" ] || [ -z "$NUMBER" ]; then
  echo "Usage: $0 --slug SLUG --name NAME --number NUM [--port auto|PORT] [--domain HOST] [--basic-auth USER] [--import archive.tgz] [--release TAG]" >&2
  exit 2
fi

if [ "$(id -u)" -ne 0 ]; then
  echo "Run as root on the app host." >&2
  exit 1
fi

if ! [[ "$SLUG" =~ ^[a-z][a-z0-9-]{0,31}$ ]]; then
  echo "Invalid slug '$SLUG' (use lowercase letters, digits, hyphen; start with a letter)." >&2
  exit 2
fi

# Operators may export a space-separated LODGEWARE_RESERVED_SLUGS list
# (for example production slugs on a shared host) to refuse accidental reuse.
case " $LODGEWARE_RESERVED_SLUGS " in
  *" $SLUG "*)
    echo "Refusing reserved slug '$SLUG'." >&2
    exit 1
    ;;
esac

RESERVED_DOMAINS="${LODGEWARE_RESERVED_DOMAINS:-}"
if [ -n "$DOMAIN" ]; then
  for d in $RESERVED_DOMAINS; do
    if [ "$DOMAIN" = "$d" ]; then
      echo "Refusing to use reserved domain $DOMAIN." >&2
      exit 1
    fi
  done
  if ! [[ "$DOMAIN" =~ ^[A-Za-z0-9][A-Za-z0-9.-]+\.[A-Za-z]{2,}$ ]]; then
    echo "Invalid domain '$DOMAIN'." >&2
    exit 2
  fi
fi

DATA="$DATA_ROOT/$SLUG"
UNIT="lodgeware-${SLUG}.service"
USER="lodgeware-$SLUG"
ADMIN_FILE="/root/${SLUG}-admin.txt"
BASIC_FILE="/root/${SLUG}-basic-auth.txt"
SUCCESS=0
CREATED_STAMP=""
STARTED_UNIT=0
INSTALLED_UNIT=0

log() { echo "new-lodge: $*"; }

used_ports() {
  python3 - << 'PY'
import json, subprocess
from pathlib import Path
used = set()
try:
    out = subprocess.check_output(["ss", "-lntH"], text=True, stderr=subprocess.DEVNULL)
    for line in out.splitlines():
        parts = line.split()
        if len(parts) < 4:
            continue
        addr = parts[3]
        if ":" in addr:
            try:
                used.add(int(addr.rsplit(":", 1)[1]))
            except ValueError:
                pass
except Exception:
    pass
root = Path("/opt/lodgeware/data")
if root.is_dir():
    for inst in root.glob("*/instance.json"):
        try:
            p = json.loads(inst.read_text()).get("port")
            if p:
                used.add(int(p))
        except Exception:
            pass
print(" ".join(str(p) for p in sorted(used)))
PY
}

pick_port() {
  local want="$1"
  local used
  used=$(used_ports)
  if [ "$want" != "auto" ]; then
    if ! [[ "$want" =~ ^[0-9]+$ ]] || [ "$want" -lt 1024 ] || [ "$want" -gt 65535 ]; then
      echo "Invalid port '$want'." >&2
      exit 2
    fi
    if echo " $used " | grep -q " $want "; then
      echo "Port $want is already in use or reserved." >&2
      exit 1
    fi
    echo "$want"
    return
  fi
  local p
  for p in $(seq 3051 3099); do
    if echo " $used " | grep -q " $p "; then
      continue
    fi
    echo "$p"
    return
  done
  echo "No free port in 3051-3099." >&2
  exit 1
}

latest_release() {
  local tag="$1"
  local dir=""
  if [ -n "$tag" ]; then
    dir="$RELEASES/$tag"
  else
    dir=$(ls -1d "$RELEASES"/v* 2>/dev/null | sort -V | tail -n 1 || true)
  fi
  if [ -z "$dir" ] || [ ! -f "$dir/apps/web/.next/BUILD_ID" ]; then
    echo "No usable release with a production build under $RELEASES." >&2
    exit 1
  fi
  echo "$dir"
}

cleanup_failed() {
  if [ "$SUCCESS" -eq 1 ]; then
    return 0
  fi
  echo "new-lodge: failed; cleaning up this slug only ($SLUG)." >&2
  if [ "$STARTED_UNIT" -eq 1 ]; then
    systemctl stop "$UNIT" >/dev/null 2>&1 || true
    systemctl disable "$UNIT" >/dev/null 2>&1 || true
  fi
  if [ "$INSTALLED_UNIT" -eq 1 ] && [ -f "/etc/systemd/system/$UNIT" ]; then
    local ts
    ts=$(date +%Y%m%d-%H%M%S)
    mkdir -p /opt/lodgeware/backups/units
    mv "/etc/systemd/system/$UNIT" "/opt/lodgeware/backups/units/${UNIT}.failed-new-lodge-$ts" || true
    systemctl daemon-reload || true
  fi
  if [ -n "${CREATED_STAMP:-}" ] && [ -f "$CREATED_STAMP" ]; then
    local ts dest
    ts=$(date +%Y%m%d-%H%M%S)
    dest="/opt/lodgeware/backups/failed-new-lodge/${SLUG}-$ts"
    mkdir -p /opt/lodgeware/backups/failed-new-lodge
    if [ -d "$DATA" ]; then
      # Do not follow the current symlink into the shared release tree.
      rm -f "$DATA/current"
      mv "$DATA" "$dest"
      echo "new-lodge: moved incomplete data dir to $dest" >&2
    fi
  fi
}

trap cleanup_failed EXIT

if [ -d "$DATA" ] || [ -e "$DATA" ]; then
  echo "Data dir already exists: $DATA" >&2
  exit 1
fi
if [ -f "/etc/systemd/system/$UNIT" ]; then
  echo "systemd unit already exists: $UNIT" >&2
  exit 1
fi
if [ -n "$IMPORT_ARCHIVE" ] && [ ! -f "$IMPORT_ARCHIVE" ]; then
  echo "Import archive not found: $IMPORT_ARCHIVE" >&2
  exit 1
fi

PORT=$(pick_port "$PORT")
RELEASE_DIR=$(latest_release "$RELEASE_TAG")
RELEASE_NAME=$(basename "$RELEASE_DIR")
SITE_URL="http://${APP_IP}:${PORT}"
if [ -n "$DOMAIN" ]; then
  SITE_URL="https://${DOMAIN}"
fi

log "slug=$SLUG port=$PORT release=$RELEASE_NAME unit=$UNIT"
[ -n "$DOMAIN" ] && log "domain=$DOMAIN"
[ -n "$IMPORT_ARCHIVE" ] && log "import=$(basename "$IMPORT_ARCHIVE")"

install -d -m 700 "$DATA" "$DATA/uploads" "$DATA/next-cache" "$DATA/backups"
CREATED_STAMP="$DATA/.new-lodge-in-progress"
date -Iseconds > "$CREATED_STAMP"
chmod 600 "$CREATED_STAMP"

python3 - "$DATA/tenant.json" "$SLUG" "$NAME" "$NUMBER" << 'PY'
import json, sys
from pathlib import Path
dest, slug, name, number = sys.argv[1:5]
short = f"{name} No. {number}"
tenant = {
  "slug": slug,
  "name": name,
  "number": str(number),
  "jurisdiction": "Grand Lodge of Iowa",
  "city": "",
  "state": "IA",
  "timezone": "America/Chicago",
  "branding": {
    "primary": "#1a2744",
    "accent": "#b8973a",
    "bg": "#f4f1e8",
    "ink": "#1c1917",
  },
  "modules": {
    "trestleboard": True,
    "calendar": True,
    "minutes": True,
    "officers": True,
    "roster": True,
    "dues": True,
    "pipeline": True,
    "tasks": True,
    "chat": True,
    "stripe": False,
    "ai_assistant": False,
    "push": False,
  },
  "integrations": {
    "grandview": {
      "enabled": False,
      "host": "",
      "ouId": "",
      "scopes": [],
      "allowLocalHandoffNotes": True,
      "allowLocalOnlyEvents": True,
      "notes": "",
    }
  },
  "petition": {
    "enabled": True,
    "pdfEnabled": False,
    "onlineEnabled": True,
    "grandviewSync": False,
    "feeCheckout": False,
    "defaultFeeCents": 0,
  },
  "payments": {"enabled": False},
  "meeting": {
    "stated": "To be filled in by the secretary",
    "time": "",
    "notes": "",
  },
  "address": {"street": "", "city": "", "state": "IA", "zip": "", "venueNote": ""},
  "mailing": {"street": "", "city": "", "state": "IA", "zip": ""},
  "contact": {"phone": "", "email": "", "public": False, "source": ""},
  "authentikGroups": {},
  "publicCopy": {
    "shortName": short,
    "applicationName": short,
    "titleDefault": f"{short} | Iowa",
    "titleTemplate": f"%s | {short}",
    "metaDescription": f"{short} is a Masonic lodge in Iowa.",
    "manifestDescription": short,
    "headerLine": "A.F. & A.M. · Iowa",
    "footerLine": f"{short} A.F. & A.M.",
    "heroBadge": short,
    "heroLead": f"Welcome to {short}. Meeting details will be posted by the secretary.",
    "heroDefaultAlt": short,
    "heroDefaultCaption": "",
    "sinceTitle": "About the lodge",
    "sinceBody": "Officers can update this public wording in the lodge tenant configuration.",
    "galleryTitle": "Gallery",
    "galleryIntro": "Photographs and historic images from the lodge.",
    "contactFromName": f"{short} Website",
    "contactSubjectPrefix": f"{short} contact",
  },
}
Path(dest).write_text(json.dumps(tenant, indent=2) + "\n")
print("wrote tenant.json")
PY

ADMIN_EMAIL="admin@${SLUG}.local"
NEXTAUTH_SECRET=$(openssl rand -hex 32)
ADMIN_PASSWORD=$(openssl rand -base64 24 | tr -d '\n')
umask 077
printf '%s\n' \
  "LodgeWare first admin for slug=${SLUG}" \
  "email=${ADMIN_EMAIL}" \
  "password=${ADMIN_PASSWORD}" \
  > "$ADMIN_FILE"
chmod 600 "$ADMIN_FILE"

export NEXTAUTH_SECRET ADMIN_PASSWORD
python3 - "$DATA/.env" "$SLUG" "$DATA" "$PORT" "$SITE_URL" "$ADMIN_EMAIL" << 'PY'
import os, sys
from pathlib import Path
dest, slug, data, port, site, email = sys.argv[1:7]
secret = os.environ["NEXTAUTH_SECRET"]
password = os.environ["ADMIN_PASSWORD"]
lines = [
    f"TENANT_SLUG={slug}",
    f"LODGEWARE_ROOT={data}/current",
    f"LODGEWARE_DATA={data}",
    f"TENANT_FILE={data}/tenant.json",
    f"DATABASE_URL=file:{data}/dev.db",
    f"UPLOAD_DIR={data}/uploads",
    f"NEXTAUTH_URL={site}",
    f"SITE_URL={site}",
    f"NEXTAUTH_SECRET={secret}",
    f"PORT={port}",
    f"ADMIN_EMAILS={email}",
    f"ADMIN_PASSWORD={password}",
]
Path(dest).write_text("\n".join(lines) + "\n")
os.chmod(dest, 0o600)
print("wrote .env (values not printed)")
PY
unset NEXTAUTH_SECRET ADMIN_PASSWORD

python3 - "$DATA/instance.json" "$SLUG" "$UNIT" "$PORT" "$DATA" << 'PY'
import json, sys
from pathlib import Path
dest, slug, unit, port, data = sys.argv[1:6]
Path(dest).write_text(json.dumps({
    "slug": slug,
    "unit": unit,
    "port": int(port),
    "health": f"http://127.0.0.1:{port}/",
    "database": f"{data}/dev.db",
    "uploads": f"{data}/uploads",
    "tenant": f"{data}/tenant.json",
    "env": f"{data}/.env",
}, indent=2) + "\n")
print("wrote instance.json")
PY

ln -sfn "$RELEASE_DIR" "$DATA/current"
log "current -> $RELEASE_DIR"

set -a
# shellcheck disable=SC1091
source "$DATA/.env"
set +a

WEB="$RELEASE_DIR/apps/web"
if [ ! -d "$WEB/node_modules/prisma" ] && [ ! -x "$WEB/node_modules/.bin/prisma" ]; then
  echo "Release $RELEASE_DIR is missing Prisma; cannot migrate." >&2
  exit 1
fi
log "prisma migrate deploy"
(
  cd "$WEB"
  export DATABASE_URL TENANT_SLUG LODGEWARE_ROOT LODGEWARE_DATA TENANT_FILE
  npx prisma migrate deploy
)

# Run tsx/prisma from the release (current client) while loading
# seed/import sources from the git tree when those files exist there.
SEED_TS="$REPO_ROOT/apps/web/prisma/seed.ts"
if [ ! -f "$SEED_TS" ]; then
  SEED_TS="$WEB/prisma/seed.ts"
fi
IMPORT_TS="$REPO_ROOT/apps/web/scripts/lodge-import.ts"
if [ ! -f "$IMPORT_TS" ]; then
  IMPORT_TS="$WEB/scripts/lodge-import.ts"
fi

if [ -n "$IMPORT_ARCHIVE" ]; then
  log "importing archive (auth accounts not included)"
  (
    cd "$WEB"
    export DATABASE_URL TENANT_SLUG LODGEWARE_ROOT LODGEWARE_DATA TENANT_FILE
    npx tsx "$IMPORT_TS" --in "$IMPORT_ARCHIVE" --slug "$SLUG" --data-dir "$DATA"
  )
  log "seeding admin user after import"
  (
    cd "$WEB"
    export DATABASE_URL TENANT_SLUG LODGEWARE_ROOT LODGEWARE_DATA TENANT_FILE
    export ADMIN_EMAILS ADMIN_PASSWORD
    npx tsx "$SEED_TS"
  )
else
  log "seeding new lodge (generic, not Example content)"
  (
    cd "$WEB"
    export DATABASE_URL TENANT_SLUG LODGEWARE_ROOT LODGEWARE_DATA TENANT_FILE
    export ADMIN_EMAILS ADMIN_PASSWORD
    npx tsx "$SEED_TS"
  )
fi

"$SCRIPT_DIR/harden-instance.sh" --slug "$SLUG"
"$SCRIPT_DIR/install-unit.sh" --slug "$SLUG" --port "$PORT" --unit "$UNIT" --description "LodgeWare ($NAME No. $NUMBER)"
INSTALLED_UNIT=1

systemctl enable --now "$UNIT"
STARTED_UNIT=1

log "waiting for port $PORT"
ok=0
for i in $(seq 1 40); do
  if curl -s -o /dev/null -w '%{http_code}' --max-time 3 "http://127.0.0.1:${PORT}/" | grep -q '^200$'; then
    ok=1
    break
  fi
  sleep 2
done
if [ "$ok" -ne 1 ]; then
  echo "Instance did not return 200 on http://127.0.0.1:${PORT}/" >&2
  journalctl -u "$UNIT" -n 60 --no-pager >&2 || true
  exit 1
fi

"$SCRIPT_DIR/smoke-instance.sh" --slug "$SLUG"
# Compare against every lodge so a copied secret is caught.
"$SCRIPT_DIR/check-secrets.sh"

edge_ssh() {
  ssh -o BatchMode=yes -o ConnectTimeout=10 -o StrictHostKeyChecking=accept-new "root@$EDGE_HOST" "$@"
}

maybe_add_dns() {
  local domain="$1"
  local current
  current=$(dig +short "$domain" A 2>/dev/null | tail -n 1 || true)
  if [ "$current" = "$EDGE_IP" ]; then
    log "DNS already points $domain -> $EDGE_IP"
    return 0
  fi
  log "DNS: add an A record for $domain -> $EDGE_IP at your DNS provider, then re-run or wait for it to resolve."
  return 1
}

install_edge_vhost() {
  local domain="$1"
  local port="$2"
  local basic_user="$3"
  local ts
  ts=$(date +%Y%m%d-%H%M%S)
  local conf="/etc/apache2/sites-available/${domain}.conf"
  local ssl="/etc/apache2/sites-available/${domain}-le-ssl.conf"
  local tmp
  tmp=$(mktemp -d)

  python3 - "$tmp/${domain}.conf" "$domain" "$port" "$basic_user" "$NAME" "$NUMBER" << 'PY'
import sys
from pathlib import Path
dest, domain, port, basic_user, name, number = sys.argv[1:7]
lines = [
    f"# Generated by LodgeWare deploy/new-lodge.sh. Do not use as a model to edit other lodges.",
    "<VirtualHost *:80>",
    f"    ServerName {domain}",
    "    ServerAdmin admin@example.com",
    "    <Location \"/.well-known/acme-challenge/\">",
    "        Require all granted",
    "    </Location>",
]
if basic_user:
    lines += [
        "    <Location />",
        "        AuthType Basic",
        f"        AuthName \"{name} No. {number}\"",
        f"        AuthUserFile /etc/apache2/.htpasswd-{domain}",
        "        Require valid-user",
        "    </Location>",
        "    <Location \"/.well-known/acme-challenge/\">",
        "        Require all granted",
        "    </Location>",
    ]
lines += [
    "    ProxyPreserveHost On",
    "    AllowEncodedSlashes NoDecode",
    "    ProxyPass /.well-known/acme-challenge/ !",
    f"    ProxyPass / http://127.0.0.1:{port}/ nocanon",
    f"    ProxyPassReverse / http://127.0.0.1:{port}/",
    "    ErrorLog ${APACHE_LOG_DIR}/%s-error.log" % domain,
    "    CustomLog ${APACHE_LOG_DIR}/%s-access.log combined" % domain,
    "</VirtualHost>",
    "",
]
Path(dest).write_text("\n".join(lines))
print("rendered http vhost")
PY

  edge_ssh "bash -s" << EOF
set -euo pipefail
ts='$ts'
conf='$conf'
ssl='$ssl'
mkdir -p /opt/lodgeware/backups/apache
if [ -f "\$conf" ]; then
  cp -a "\$conf" "/opt/lodgeware/backups/apache/\$(basename "\$conf").before-new-lodge-\$ts"
fi
if [ -f "\$ssl" ]; then
  cp -a "\$ssl" "/opt/lodgeware/backups/apache/\$(basename "\$ssl").before-new-lodge-\$ts"
fi
EOF
  scp -o BatchMode=yes -o ConnectTimeout=10 "$tmp/${domain}.conf" "root@${EDGE_HOST}:${conf}"
  edge_ssh "a2ensite '${domain}.conf' && apache2ctl configtest && systemctl reload apache2"
  rm -rf "$tmp"
  log "installed HTTP vhost for $domain on the edge (backed up first if it already existed)"
}

ensure_basic_auth() {
  local domain="$1"
  local user="$2"
  local pass
  pass=$(openssl rand -base64 18 | tr -d '\n')
  printf '%s\n' \
    "LodgeWare edge basic-auth for ${domain}" \
    "user=${user}" \
    "password=${pass}" \
    > "$BASIC_FILE"
  chmod 600 "$BASIC_FILE"
  printf '%s' "$pass" | edge_ssh "umask 077; htpasswd -i -c /etc/apache2/.htpasswd-${domain} $(printf '%q' "$user") && chmod 640 /etc/apache2/.htpasswd-${domain} && chown root:www-data /etc/apache2/.htpasswd-${domain}"
  log "basic-auth user=$user (password stored in $BASIC_FILE, not printed)"
  unset pass
}

patch_ssl_vhost() {
  local domain="$1"
  local port="$2"
  local basic_user="$3"
  edge_ssh "bash -s" << EOF
set -euo pipefail
ssl=/etc/apache2/sites-available/${domain}-le-ssl.conf
if [ ! -f "\$ssl" ]; then
  echo "SSL vhost not present yet"
  exit 0
fi
python3 - "\$ssl" "$domain" "$port" "$basic_user" "$NAME" "$NUMBER" << 'PY'
import sys
from pathlib import Path
path, domain, port, basic_user, name, number = sys.argv[1:7]
text = Path(path).read_text()
changed = False
if "X-Forwarded-Proto" not in text:
    text = text.replace(
        "ProxyPreserveHost On",
        "ProxyPreserveHost On\n    RequestHeader set X-Forwarded-Proto \\"https\\"",
        1,
    )
    changed = True
if "AllowEncodedSlashes" not in text:
    needle = "RequestHeader set X-Forwarded-Proto \\"https\\""
    if needle in text:
        text = text.replace(needle, needle + "\n    AllowEncodedSlashes NoDecode", 1)
    else:
        text = text.replace("ProxyPreserveHost On", "ProxyPreserveHost On\n    AllowEncodedSlashes NoDecode", 1)
    changed = True
if basic_user and "AuthType Basic" not in text:
    auth_lines = [
        "    <Location />",
        "        AuthType Basic",
        "        AuthName \\"%s No. %s\\"" % (name, number),
        "        AuthUserFile /etc/apache2/.htpasswd-%s" % domain,
        "        Require valid-user",
        "    </Location>",
        "    <Location \\"/.well-known/acme-challenge/\\">",
        "        Require all granted",
        "    </Location>",
        "",
    ]
    text = text.replace("<VirtualHost *:443>", "<VirtualHost *:443>\n" + "\n".join(auth_lines), 1)
    changed = True
if changed:
    Path(path).write_text(text)
    print("patched ssl vhost")
else:
    print("ssl vhost already had required directives")
PY
apache2ctl configtest && systemctl reload apache2
EOF
}

if [ -n "$DOMAIN" ]; then
  dns_ok=0
  if maybe_add_dns "$DOMAIN"; then
    dns_ok=1
  fi
  if [ -n "$BASIC_AUTH_USER" ]; then
    ensure_basic_auth "$DOMAIN" "$BASIC_AUTH_USER"
  fi
  install_edge_vhost "$DOMAIN" "$PORT" "$BASIC_AUTH_USER"
  if [ "$dns_ok" -eq 1 ]; then
    log "running certbot --apache for $DOMAIN"
    if edge_ssh "certbot --apache -d '$DOMAIN' --non-interactive --agree-tos --email admin@example.com --redirect"; then
      patch_ssl_vhost "$DOMAIN" "$PORT" "$BASIC_AUTH_USER"
      log "TLS issued for $DOMAIN"
    else
      log "certbot failed; HTTP vhost is in place. Re-run certbot on the edge when DNS is ready. Existing lodges were not changed."
    fi
  else
    log "skipped certbot because $DOMAIN does not yet resolve to $EDGE_IP. HTTP vhost is in place."
  fi
fi

rm -f "$CREATED_STAMP"
SUCCESS=1

echo
echo "NEW LODGE READY"
echo "  slug:        $SLUG"
echo "  name:        $NAME No. $NUMBER"
echo "  unit:        $UNIT"
echo "  port:        $PORT"
echo "  release:     $RELEASE_NAME"
echo "  data:        $DATA"
echo "  lan:         http://${APP_IP}:${PORT}/"
if [ -n "$DOMAIN" ]; then
  echo "  domain:      https://${DOMAIN}/"
fi
echo "  admin file:  $ADMIN_FILE (mode 600; password not printed)"
if [ -n "$BASIC_AUTH_USER" ]; then
  echo "  basic-auth:  $BASIC_FILE (mode 600; password not printed)"
fi
echo "  modules:     stripe=off ai_assistant=off push=off (no keys issued)"
echo "  secrets:     unique NEXTAUTH_SECRET; check-secrets passed"
