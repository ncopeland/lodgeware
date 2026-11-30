# Adding a lodge

This guide is for a systemd (or similar) install of a new lodge instance on a host that may already run other instances. For a single lodge on Docker, see `docs/docker.md` and the setup wizard instead.

## What you need

- The LodgeWare application tree (`LODGEWARE_REPO`, default `/opt/lodgeware`)
- A unique slug (`example`, `mylodge`, …), a free port, and a data directory
- Root (or equivalent) access if you are installing a systemd unit and a TLS proxy

Do not copy another lodge's `.env`, database, uploads, or Stripe keys.

## 1. Tenant file

Copy `tenants/example.json` to `tenants/<slug>.json` (and into the data directory as `tenant.json` when you create it) and change at least:

- `slug`, `name`, `number`, `city`, `state`, `timezone`
- Address, mailing address, contact (keep `contact.public` false unless the lodge wants phone and email on the public site)
- `modules` — turn off anything the lodge does not use. Leave `stripe`, `ai_assistant`, and `push` off unless they have been opted in and keys exist
- `affiliation` / `style` — set in the first-time wizard at `/setup` or later under Website settings. The jurisdiction registry then fills Grand Lodge name, website, and — for Iowa — petition wording from the lodge state. See `docs/jurisdictions.md`

Optional: `branding.mark` is a site-relative path to the lodge's own emblem (for example an uploaded `/api/media/site/logo.png`). When it is omitted, the default emblem-free LodgeWare mark is shown. LodgeWare does not ship a Masonic emblem.

## 2. Data directory

Put per-instance state outside the code tree:

    sudo mkdir -p /opt/lodgeware/data/<slug>/uploads
    # DATABASE_URL=file:/opt/lodgeware/data/<slug>/dev.db

Create a unique `.env` in that directory. Required:

- `NEXTAUTH_SECRET` — unique per instance (`openssl rand -hex 32`)
- `NEXTAUTH_URL` and `SITE_URL` — the public `https://` origin
- `TENANT_SLUG`, `LODGEWARE_ROOT`, `LODGEWARE_DATA`, `TENANT_FILE`, `DATABASE_URL`, `UPLOAD_DIR`

`deploy/check-secrets.sh` confirms each instance has its own `NEXTAUTH_SECRET` (it compares hashes and never prints values).

## 3. Database

From `apps/web`, with the instance env loaded:

    npm run db:migrate
    ADMIN_PASSWORD='...' npm run db:seed   # only for a new empty sample database

The public seed refuses reserved production slugs and only inserts fictional sample data.

## 4. systemd unit

Use `deploy/lodgeware.service.tmpl` and `deploy/install-unit.sh`. Give the instance its own unit name, user, port, and data directory. Confirm `apps/web/package.json` has `"start": "next start"` with no hardcoded `-p`, so `PORT` from the unit is honored.

A new unit can start without rebuilding if `apps/web/.next` is already a current production build. The shared build must not bake one tenant into static pages. The root layout and `src/app/manifest.ts` are `force-dynamic`. If you add a public page that does not already fetch lodge data, keep that setting (or mark the page dynamic).

## 5. Reverse proxy and DNS

See `deploy/DNS.md`. Point a hostname at the proxy, terminate TLS, and proxy to the instance port. Do not change another lodge's vhost, certificate, or DNS records while doing this.

## 6. Check

- The new origin shows this lodge's name, not another lodge's
- The new lodge uses its own database (a test edit does not appear on another instance)
- `deploy/smoke-instance.sh --slug <slug>` succeeds
