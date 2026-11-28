#!/usr/bin/env bash
# Provision or update a LodgeWare LXC container on a Proxmox VE node.
# Run as root on the PVE node. You must set VMID, IP, and GW — there are no defaults.
# Example: VMID=200 IP=192.0.2.10 GW=192.0.2.1 TENANT=example ./provision-ct.sh
set -euo pipefail

: "${VMID:?Set VMID to an unused container ID, for example 200}"
: "${IP:?Set IP to the container address, for example 192.0.2.10}"
: "${GW:?Set GW to the gateway address, for example 192.0.2.1}"
HOSTNAME="${HOSTNAME:-lodgeware}"
STORAGE="${STORAGE:-local}"
TEMPLATE_STORAGE="${TEMPLATE_STORAGE:-local}"
TENANT="${TENANT:-example}"
APP_SRC="${APP_SRC:-/opt/lodgeware}"

echo "==> LodgeWare CT $VMID ($HOSTNAME @ $IP) tenant=$TENANT"

if ! pct status "$VMID" &>/dev/null; then
  TEMPLATE=$(pveam list "$TEMPLATE_STORAGE" | awk '/debian-12-standard/ {print $1; exit}')
  if [[ -z "${TEMPLATE:-}" ]]; then
    echo "Download Debian 12 template: pveam update && pveam download $TEMPLATE_STORAGE debian-12-standard_..."
    exit 1
  fi
  pct create "$VMID" "$TEMPLATE" \
    --hostname "$HOSTNAME" \
    --cores 2 \
    --memory 1536 \
    --swap 512 \
    --net0 name=eth0,bridge=vmbr0,ip=${IP}/24,gw=${GW} \
    --nameserver 1.1.1.1 \
    --ostype debian \
    --unprivileged 1 \
    --onboot 1 \
    --rootfs ${STORAGE}:12 \
    --timezone America/Chicago
fi

pct start "$VMID" 2>/dev/null || true
sleep 3

pct exec "$VMID" -- bash -lc '
set -e
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq curl ca-certificates nginx
if ! command -v node >/dev/null; then
  curl -fsSL https://deb.nodesource.com/setup_20.x | bash -
  apt-get install -y -qq nodejs
fi
mkdir -p /opt/lodgeware /var/lib/lodgeware/uploads/minutes
'

tar -C "$APP_SRC" --exclude=apps/web/node_modules --exclude=apps/web/.next \
  --exclude=apps/web/prisma/dev.db --exclude=apps/web/prisma/dev.db-journal \
  -cf - . | pct exec "$VMID" -- tar -C /opt/lodgeware -xf -

pct exec "$VMID" -- bash -lc "
set -e
cd /opt/lodgeware/apps/web
if [[ ! -f .env ]]; then
  cp .env.example .env
  sed -i 's|file:./prisma/dev.db|file:/var/lib/lodgeware/lodgeware.db|' .env
  sed -i \"s|change-me-generate-with-openssl-rand-hex-32|\$(openssl rand -hex 32)|\" .env
  sed -i 's|TENANT_SLUG=.*|TENANT_SLUG=${TENANT}|' .env
  sed -i 's|UPLOAD_DIR=.*|UPLOAD_DIR=/var/lib/lodgeware/uploads|' .env
  sed -i 's|NEXTAUTH_URL=.*|NEXTAUTH_URL=http://${IP}|' .env
  sed -i 's|SITE_URL=.*|SITE_URL=http://${IP}|' .env
fi
cp /opt/lodgeware/tenants/${TENANT}.json /opt/lodgeware/apps/web/tenants/${TENANT}.json
npm ci || npm install
npx prisma generate
npx prisma db push
npm run db:seed
npm run build
cat >/etc/systemd/system/lodgeware.service <<EOF
[Unit]
Description=LodgeWare
After=network.target

[Service]
Type=simple
WorkingDirectory=/opt/lodgeware/apps/web
Environment=NODE_ENV=production
Environment=PORT=3000
EnvironmentFile=/opt/lodgeware/apps/web/.env
ExecStart=/usr/bin/npm run start -- -p 3000 -H 0.0.0.0
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
EOF

cat >/etc/nginx/sites-available/lodgeware <<EOF
server {
  listen 80 default_server;
  server_name _;
  client_max_body_size 25m;
  location / {
    proxy_pass http://127.0.0.1:3000;
    proxy_http_version 1.1;
    proxy_set_header Host \\\$host;
    proxy_set_header X-Real-IP \\\$remote_addr;
    proxy_set_header X-Forwarded-For \\\$proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto \\\$scheme;
  }
}
EOF
ln -sfn /etc/nginx/sites-available/lodgeware /etc/nginx/sites-enabled/lodgeware
rm -f /etc/nginx/sites-enabled/default
systemctl daemon-reload
systemctl enable --now lodgeware
systemctl reload nginx
curl -sf -o /dev/null -w '%{http_code}\\n' http://127.0.0.1:3000/ || true
"

echo "CT $VMID ready at http://${IP}/"
echo "For a host systemd install, see deploy/examples and deploy/DNS.md."
