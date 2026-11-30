# Self-hosting LodgeWare

This guide is for a lodge secretary or a trusted Brother who is willing to run a small server. You do not need to be a professional systems administrator. If you would rather have someone else run it, see [self-host-vs-hosted.md](self-host-vs-hosted.md).

LodgeWare ships as a Docker image. Your lodge data (the website copy, the member database, and uploads) lives in one Docker volume and can be moved to another machine. Upgrades are one command. Optional services such as card payments, the officer AI assistant, and outbound email use **your** keys and accounts only. LodgeWare does not ship a shared API key, a shared mail hub, or a proxy.

## What you need

| Resource | Minimum | Comfortable |
| --- | --- | --- |
| CPU | 1 core | 2 cores |
| RAM | 1 GB running, 2 GB if you build the image on the same machine | 2 GB |
| Disk | 2 GB for the app plus room for photos and backups | 10 GB |
| Software | Docker Engine 24 or later, with Compose V2 (`docker compose version`) | The current Docker Desktop or Docker Engine packages |
| Network | A machine that can reach the internet for Let's Encrypt, email, and optional APIs | A public hostname pointing at the machine for HTTPS |

A small VPS, a spare always-on PC, or a home lab is enough for one lodge. Windows and macOS work through Docker Desktop; Linux is the usual choice for a server.

Check the versions you have:

```bash
docker --version
docker compose version
```

You want Compose V2 (the `docker compose` plugin, not the old `docker-compose` Python tool). Version 2.20 or later is a safe target.

## Install

1. Install Docker using the official instructions for your operating system: [https://docs.docker.com/get-docker/](https://docs.docker.com/get-docker/).
2. Clone this repository (or copy the `docker-compose.yml`, `.env.example`, and `deploy/docker/Caddyfile` if you are using a published image and do not want the full source tree).

```bash
git clone https://github.com/ncopeland/lodgeware.git
cd lodgeware
cp .env.example .env
```

3. Edit `.env`. At a minimum, set a long admin password and a session secret:

```bash
openssl rand -hex 32
```

Put that value in `NEXTAUTH_SECRET`. Set `ADMIN_PASSWORD` to a password only the secretary or webmaster will use. Set `LODGE_NAME`, `LODGE_NUMBER`, `ADMIN_EMAIL`, and `TENANT_SLUG` (lowercase letters, numbers, and hyphens; for example `mylodge`). Leave every optional key blank until you need that feature.

4. Start the application:

```bash
docker compose up --build
```

The first build can take several minutes. When it is ready, open http://localhost:3000/ (or `http://YOUR-SERVER:3000/`). If you left `LODGE_NAME` or `ADMIN_PASSWORD` empty, a setup wizard asks for the lodge name, number, admin email, and password.

Sign in at http://localhost:3000/login with the admin email and password you chose.

To run it in the background:

```bash
docker compose up -d --build
```

Stop it with `docker compose down`. **Do not** add `-v` unless you intend to delete the lodge data volume.

### Using the published image

Once the `v0.8.2` image is published, you can skip the local build:

```bash
docker pull ghcr.io/ncopeland/lodgeware:v0.8.2
```

Then either retag it as `lodgeware:local` (the name `docker-compose.yml` uses) or change the `image:` line in `docker-compose.yml` to `ghcr.io/ncopeland/lodgeware:v0.8.2`. After that, `docker compose up -d` is enough; you do not need `--build`.

## First-run data

Everything the lodge owns lives in the Docker volume `lodgeware-data` (the Compose project name is prepended, so you may see `lodgeware-lodgeware-data` in `docker volume ls`):

- `tenant.json` — lodge name, modules, public copy
- `.env` — secrets and runtime settings for this instance
- `dev.db` — SQLite database (members, dues, minutes, and so on)
- `uploads/` — photos and uploaded documents

The application container sees this directory as `/data`.

## Environment variables

Values go in the `.env` file next to `docker-compose.yml`, or in the instance `/data/.env`. Never commit a real `.env`. The `.env.example` files in this repository contain **placeholders only**.

### Required to run

| Variable | What it does |
| --- | --- |
| `TENANT_SLUG` | Short id for this lodge, for example `mylodge`. Letters, numbers, and hyphens. |
| `NEXTAUTH_URL` | Public URL of the site, for example `http://localhost:3000` or `https://lodge.example.com`. |
| `SITE_URL` | Usually the same as `NEXTAUTH_URL`. |
| `NEXTAUTH_SECRET` | Random string used to sign sessions. Generate with `openssl rand -hex 32`. |

On first run the entrypoint can generate `NEXTAUTH_SECRET` for you if it is empty, but it is better to set your own and keep it in backups.

### Required for an unattended first run (otherwise use the wizard)

| Variable | What it does |
| --- | --- |
| `LODGE_NAME` | Display name, for example `Example Lodge`. |
| `LODGE_NUMBER` | Lodge number. |
| `ADMIN_EMAIL` | First admin sign-in email. |
| `ADMIN_PASSWORD` | First admin password. Change it after you sign in if you need to share the server later. |

Optional first-run helpers: `LODGE_IMPORT` (path to a LodgeWare archive to load), `LODGEWARE_PORT` (host port, default `3000`), `LODGEWARE_DOMAIN` (hostname for the Caddy TLS profile).

### Optional: Super Intelligent Secretary (officer AI chat)

Turn `modules.ai_assistant` on in `tenant.json` **and** set your own key. If the module is on but the key is missing, officers see a clear message and the chat stays off. The rest of the site is unaffected.

| Variable | What it does |
| --- | --- |
| `AI_API_KEY` | Your API key. Required to enable the chat. |
| `AI_PROVIDER` | `xai` (default), `openai`, or `custom`. |
| `AI_BASE_URL` | OpenAI-compatible API root. Defaults to `https://api.x.ai/v1` for xAI, or `https://api.openai.com/v1` for OpenAI. Set this for a self-hosted or other compatible server. |
| `AI_MODEL` | Model name. Defaults to `grok-4.7` (xAI) or `gpt-4o-mini` (OpenAI). |
| `XAI_API_KEY` / `XAI_MODEL` | Accepted aliases for `AI_API_KEY` and `AI_MODEL`. |

**Where to get a key:** [xAI console](https://console.x.ai) for Grok, or [OpenAI](https://platform.openai.com/api-keys) for GPT models. Any other server that speaks the OpenAI Chat Completions API can be used with `AI_PROVIDER=custom` and `AI_BASE_URL`.

**Cost:** These providers charge for tokens used. Light officer use (drafting a page or caption now and then) is typically a few dollars a month or less; a busy month of long sessions costs more. LodgeWare does not mark up or resell this. There is no bundled or Ilion-hosted model.

### Optional: Stripe (Pay Now and petition fees)

Turn `modules.stripe` on, enable payments in `tenant.json`, **and** set lodge-owned Stripe keys. If the module is on but the keys are missing, officers see a message on the dues page and can still record cash or check payments. Visitors are not sent through a broken checkout.

| Variable | What it does |
| --- | --- |
| `STRIPE_PUBLISHABLE_KEY` | Publishable key from the lodge’s Stripe account (`pk_test_…` or `pk_live_…`). |
| `STRIPE_SECRET_KEY` | Secret key (`sk_test_…` or `sk_live_…`). |
| `STRIPE_WEBHOOK_SECRET` | Webhook signing secret (`whsec_…`) for `/api/payments/webhooks/stripe`. |

The tenant file names the environment variables (it does not contain the key values). See [payments.md](payments.md).

**Where to get keys:** [Stripe Dashboard](https://dashboard.stripe.com) under the lodge’s own account (the lodge’s EIN and bank account, not a platform account).

**Cost:** Stripe’s ordinary card processing fees. LodgeWare does not add a platform fee and does not use a shared Stripe account.

### Optional: outbound email (SMTP)

Used for the public contact form, a notice when someone submits an online petition, and password-reset links. There is no shared mail hub and no bundled “mail AI.”

| Variable | What it does |
| --- | --- |
| `SMTP_HOST` | Your SMTP server, for example `smtp.example.com`. |
| `SMTP_PORT` | Usually `587` (STARTTLS) or `465` (TLS). Default `587`. |
| `SMTP_SECURE` | Set `true` for implicit TLS (typical on port 465). |
| `SMTP_USER` | SMTP username, often the mailbox address. |
| `SMTP_PASS` | SMTP password or app password. |
| `CONTACT_TO` | Where contact and petition mail should be delivered (otherwise the email in `tenant.json`). |
| `CONTACT_FROM` | From address. Defaults to `noreply@` plus your site hostname. |

If `SMTP_HOST` is empty, LodgeWare will use `/usr/sbin/sendmail` when that program exists on the host. In the Docker image it usually does not, so set SMTP.

If no mail transport is configured, the contact form tells the visitor that outgoing email is not set up yet (it does not crash), password reset tells the officer how to configure SMTP, and an online petition is still saved even if the notification email cannot be sent.

**Where to get it:** the lodge’s Google Workspace or Microsoft 365 mailbox (often with an “app password”), or a transactional provider the lodge already pays for. Follow that provider’s SMTP instructions.

**Cost:** often included with the mailbox you already have. Transactional providers have their own free or paid tiers.

### Optional: Cloudflare Turnstile (form spam protection)

| Variable | What it does |
| --- | --- |
| `TURNSTILE_SITE_KEY` | Site key, also accepted as `NEXT_PUBLIC_TURNSTILE_SITE_KEY`. |
| `TURNSTILE_SECRET` | Secret key, used only on the server. |

The site key is passed into the form at run time, so a pre-built image can use your key without rebuilding.

**Where to get it:** [Cloudflare Dashboard](https://dash.cloudflare.com) → Turnstile. Create a widget for your hostname.

**Cost:** Turnstile is free for typical lodge-scale traffic.

### Optional: Grand View

| Variable | What it does |
| --- | --- |
| `GRANDVIEW_API_KEY` | API key issued to the lodge. Also requires host and OU settings in `tenant.json`. |

See [integrations-grandview.md](integrations-grandview.md). If the key is missing, Grand View sync stays off and local records remain the source of truth.

### Optional: Web Push

Push stays off until the lodge opts in **and** sets its own VAPID keys. There is no shared push service. Sample tenants `example` and `testlodge` leave it off.

1. In the lodge’s `tenant.json` (the copy in the data directory), set `"push": true` inside `modules`. The `Lodge.modulePush` column also turns it on; both default to false. Setting the tenant flag is enough.
2. Generate a key pair and put it in `.env`. From `apps/web` (the `web-push` package is already a dependency):

```bash
npx web-push generate-vapid-keys
```

| Variable | What it does |
| --- | --- |
| `WEB_PUSH_VAPID_PUBLIC_KEY` | Public key from the command above. The browser uses this to subscribe. |
| `WEB_PUSH_VAPID_PRIVATE_KEY` | Private key. Keep it in `.env` only. Lodge exports strip it. |
| `WEB_PUSH_VAPID_SUBJECT` | Optional `mailto:` address or `https://` origin. If omitted, LodgeWare uses the origin of `SITE_URL` or `NEXTAUTH_URL`. |
| `WEB_PUSH_REMINDER_LEAD_HOURS` | How long before a meeting to send one reminder. Default `24`. Allowed range is 1–168. |
| `WEB_PUSH_SCHEDULER` | `inline` (default), `external`, or `off`. |

Names reserved in older notes (`VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`) are still read when the `WEB_PUSH_` names are empty.

Restart the container or the systemd unit after changing `.env`. If the module is on but the keys or a subject are missing, members see that delivery is not configured and nothing is sent. The rest of the site keeps working.

Signed-in members turn alerts on or off for the device they are using at `/portal/notifications` (also linked from Install and More). A test notice goes only to that member. On iPhone, install the site from Safari and open it from the home screen (iOS 16.4 or later) before enabling alerts.

What gets sent, only to members who opted in on that device:

- A reminder before a meeting that has a real start time. The time in the notice is the lodge timezone. Date TBD events are not reminded.
- A notice when an officer adds a meeting, or changes its title, time, or location.
- A notice when a new trestleboard announcement is posted. A push failure does not undo the save.

Tapping the notice opens the members calendar (or the trestleboard), not the public calendar. Closed events are included for members. The public site is not notified.

**Reminders in Docker and on a multi-instance host.** Each lodge runs as its own process with its own database (one Compose service, or one systemd unit per lodge). That process checks for due reminders about every 5 minutes. A row in `PushDelivery` claims the reminder, so a second tick or a second process using the same database does not send it again. A meeting that was just created or changed inside the lead window does not also get a reminder.

To run the check outside the web process, set `WEB_PUSH_SCHEDULER=external` and schedule:

```bash
cd /opt/lodgeware/apps/web
npx tsx scripts/push-reminders.ts
```

The script prints counts only. An example systemd timer is `deploy/examples/lodgeware-push-reminders.timer.example`. `WEB_PUSH_SCHEDULER=off` disables reminders. Create and change notices still send when the module and keys are on.

**Cost:** none from LodgeWare. The browser vendor delivers the notification. You do not sign up for a push account.

### Maps

LodgeWare does not call a maps or geocoding API and does not need a maps key. Addresses are shown as text. The lodge’s state, when it is not set explicitly, is inferred from the ZIP prefix using a built-in table.

### Other optional settings

OIDC (Authentik or another provider) uses `OIDC_ISSUER`, `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET`, and `ADMIN_EMAILS`. Leave them blank for email-and-password sign-in. See `apps/web/.env.example`.

`RESERVED_SLUGS` is a comma-separated list of tenant slugs that the seed script must refuse to touch. It defaults to empty.

## HTTPS and a public domain

### Option A — Caddy (included)

Point the hostname’s A (or AAAA) record at your server, then:

```bash
# in .env
LODGEWARE_DOMAIN=lodge.example.com
NEXTAUTH_URL=https://lodge.example.com
SITE_URL=https://lodge.example.com
```

```bash
docker compose --profile caddy up -d
```

Caddy listens on ports 80 and 443, obtains a Let’s Encrypt certificate, and proxies to LodgeWare. The Caddyfile is `deploy/docker/Caddyfile`. Ports 80 and 443 must be free and reachable from the internet.

### Option B — nginx on the host

Keep LodgeWare on localhost and put nginx (or another proxy you already run) in front:

```nginx
server {
    listen 443 ssl http2;
    server_name lodge.example.com;

    # ssl_certificate and ssl_certificate_key: your existing cert paths
    # (certbot, or whatever you already use).

    client_max_body_size 25m;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
    }
}
```

Set `NEXTAUTH_URL` and `SITE_URL` to `https://lodge.example.com`. A short HTTP→HTTPS server block on port 80 is also a good idea. See [deploy/DNS.md](../deploy/DNS.md) and the Apache examples under `deploy/examples/`.

## Backups and restore

Back up the data volume. The application code is in the image and can be pulled again.

List volumes to see the exact name:

```bash
docker volume ls | grep lodgeware
```

Create a backup directory and copy the volume out (stop the app first so the database is quiet):

```bash
mkdir -p backups
docker compose stop
docker run --rm \
  -v lodgeware-lodgeware-data:/data \
  -v "$PWD/backups:/backup" \
  alpine tar czf /backup/lodgeware-data-$(date +%Y%m%d).tgz -C /data .
docker compose start
```

If your volume name is different, substitute it after `-v` (the part before `:/data`). Confirm the archive contains `dev.db`, `tenant.json`, `.env`, and `uploads/`:

```bash
tar tzf backups/lodgeware-data-YYYYMMDD.tgz
```

Store a copy off the machine (another disk, or the secretary’s encrypted backup drive). The archive includes `.env`, so treat it as sensitive.

Restore onto an empty (or deliberately replaced) volume:

```bash
docker compose stop
docker run --rm \
  -v lodgeware-lodgeware-data:/data \
  -v "$PWD/backups:/backup" \
  alpine sh -c "rm -rf /data/* /data/.[!.]* && tar xzf /backup/lodgeware-data-YYYYMMDD.tgz -C /data"
docker compose start
```

Use the real filename. This replaces the volume contents. Keep the previous backup until you have signed in and checked the site.

## Upgrades and rollback

**Upgrade (one command), after a backup:**

```bash
docker compose pull
docker compose up -d
```

If you build from source instead of pulling a published tag:

```bash
git pull
docker compose up -d --build
```

On start, the image runs `prisma migrate deploy` against the existing database. Do not run `db push` against a live lodge database.

**Rollback:** restore the previous image tag and, if a migration misfired, restore the volume backup you took first.

```bash
# example: return to the previous published tag
# (edit docker-compose.yml so image: is the older tag, or retag it as lodgeware:local)
docker pull ghcr.io/ncopeland/lodgeware:v0.8.2
docker tag ghcr.io/ncopeland/lodgeware:v0.8.2 lodgeware:local
docker compose up -d
```

If you also need the data from before the upgrade, restore the volume backup as described above, then start that older tag.

## Architecture (short)

- One container runs the Next.js application and, on first start, a short setup wizard if needed.
- SQLite and uploads stay in `/data`.
- An optional second container (Caddy) terminates HTTPS.
- There is no required sidecar for email, payments, or AI. Those features call *your* SMTP host, Stripe account, or AI provider directly from the app container when you have configured keys.
- Default brand marks in the image have no Masonic emblem. A lodge emblem is supplied only through that lodge’s tenant config.

## Troubleshooting

**The site never comes up.** Run `docker compose logs --tail 100` and look for the setup wizard or a migration error. Confirm port 3000 (or `LODGEWARE_PORT`) is not already in use: `docker compose ps`.

**I see the wizard again after I already set the lodge up.** The `/data` volume was recreated. `docker compose down -v` deletes it. Restore a backup if you have one.

**I cannot sign in.** Check `NEXTAUTH_URL` and `SITE_URL` match the URL in your browser (including `https` and the hostname). A mismatch behind a proxy is the usual cause.

**The contact form says outgoing email is not set up.** Set `SMTP_HOST` and the related variables in `.env`, then `docker compose up -d` so the container sees them. Add `CONTACT_TO` if the tenant file has no secretary email.

**SISec says there is no API key.** Add `AI_API_KEY` (or `XAI_API_KEY`) to `.env`, keep `modules.ai_assistant` on, and recreate the container (`docker compose up -d`). LodgeWare will not use a shared key.

**Pay Now is missing or shows an unconfigured message.** Confirm `modules.stripe` and `payments.enabled` in `tenant.json`, and that `STRIPE_SECRET_KEY` is set in the environment the container actually has (`docker compose exec lodgeware sh -c 'test -n "$STRIPE_SECRET_KEY" && echo set'` — this prints `set` or nothing, never the key).

**Notifications say delivery is not configured.** Set `modules.push` to true and set `WEB_PUSH_VAPID_PUBLIC_KEY` and `WEB_PUSH_VAPID_PRIVATE_KEY`, then recreate the container. Confirm the private key is present without printing it: `docker compose exec lodgeware sh -c 'test -n "$WEB_PUSH_VAPID_PRIVATE_KEY" && echo set'`. The subject can be omitted when `SITE_URL` or `NEXTAUTH_URL` is an http(s) URL.

**HTTPS certificates fail with Caddy.** The hostname must already point at this machine, and ports 80 and 443 must be reachable from the internet. Check DNS with `dig +short lodge.example.com`.

**I ran out of disk.** Photos in `uploads/` and leftover Docker images are the usual cause. Remove unused images with `docker image prune` (this does not delete the data volume). Back up, then delete old backup archives you have already copied elsewhere.

**How do I move to a new server?** On the old machine, take a volume backup. On the new machine, install Docker, start LodgeWare once so the volume exists, stop it, restore the archive into that volume, set `NEXTAUTH_URL` / `SITE_URL` to the new address if the domain changed, and start again.

## See also

- [docker.md](docker.md) — image and volume notes
- [backups.md](backups.md) — systemd-host backup layout
- [payments.md](payments.md)
- [sisec.md](sisec.md)
- [adding-a-lodge.md](adding-a-lodge.md) — running without Docker, or more than one lodge on one host
- [../RELEASE.md](../RELEASE.md)
