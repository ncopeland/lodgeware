# LodgeWare

A free and open-source website and members portal for Masonic lodges. One packaged application gives a lodge a public site and a signed-in area for the work of the lodge.

Any lodge may run it on its own, at no cost. Optional paid hosting and support is available from [Ilion IT](https://ilionit.com) if you would rather not operate the server yourself.

**License:** [GPL-2.0-or-later](LICENSE). See [docs/licenses.md](docs/licenses.md) for how that interacts with third-party dependencies.

## Features

**Public website**

- Home, history, photo gallery, “What is Masonry,” how to join (PDF and online petition), public calendar, and a visit/contact form
- Installable mobile web app (PWA) with an `/install` guide
- Default LodgeWare branding is an emblem-free “LW” mark. A lodge emblem, if the lodge wants one, comes only from that lodge’s own tenant configuration

**Members area** (after sign-in)

- Trestleboard (announcements)
- Calendar, including closed events
- Group chat (lodge and officers)
- Roster and officer succession
- Minutes archive and bylaws (versioned documents)
- Dues ledger, including voids, refunds, corrections, and Grand Lodge remittance tracking
- Candidate / degree pipeline and lodge tasks
- Officer website editor, including custom public pages in the top menu

**Optional, bring-your-own-key**

Features that talk to a third party stay off until you add *your* key or account. LodgeWare does not ship shared API keys, a shared mail hub, or a proxy.

- Stripe Pay Now and petition fee checkout (`modules.stripe`), using the lodge’s own Stripe account
- Super Intelligent Secretary (SISec) officer assistant (`modules.ai_assistant`), using your xAI, OpenAI, or other OpenAI-compatible key
- Outbound email (contact form, petition notice, password reset) through your SMTP account, or a local sendmail-compatible program
- Cloudflare Turnstile on public forms
- Grand View integration when the lodge has API access (the client is ready; live access depends on the vendor)
- Web Push for signed-in members (`modules.push`), using VAPID keys the lodge generates itself. There is no shared push service. Members can turn on meeting reminders and trestleboard notices for a device. See [docs/self-hosting.md](docs/self-hosting.md).

Each lodge also turns feature modules on or off in its tenant file. Maps are not a third-party service: addresses are shown as text, and state is inferred from ZIP prefixes offline.

## Quick start

You need Docker and Docker Compose. About 1 CPU, 1 GB of RAM, and 2 GB of disk are enough for a single lodge; 2 GB of RAM is more comfortable during image builds.

```bash
git clone https://github.com/ncopeland/lodgeware.git
cd lodgeware
cp .env.example .env
# Set ADMIN_PASSWORD and NEXTAUTH_SECRET in .env (openssl rand -hex 32).
# Or skip those two and use the setup wizard in the browser after compose starts.
docker compose up --build
```

Open http://localhost:3000/ and complete the setup wizard if you did not set `LODGE_NAME` and `ADMIN_PASSWORD`. Data lives in the `lodgeware-data` volume (`tenant.json`, `.env`, `dev.db`, `uploads/`).

Unattended first run (no wizard):

```bash
export TENANT_SLUG=mylodge
export LODGE_NAME="My Lodge"
export LODGE_NUMBER=123
export ADMIN_EMAIL=secretary@example.com
export ADMIN_PASSWORD='choose-a-long-password'
docker compose up --build
```

The published image, once CI has pushed a tag, is `ghcr.io/ncopeland/lodgeware`. To use it instead of building locally, set `image: ghcr.io/ncopeland/lodgeware:v0.8.2` in `docker-compose.yml` (or pull that tag and retag it as `lodgeware:local`).

Automatic TLS with Caddy: set `LODGEWARE_DOMAIN` to a hostname that already points at the machine, then `docker compose --profile caddy up --build`.

Full self-host instructions — requirements, every environment variable, HTTPS, backups, upgrades, optional keys, and troubleshooting — are in **[docs/self-hosting.md](docs/self-hosting.md)**.

## Documentation

- [Self-hosting](docs/self-hosting.md) — the operator guide
- [Docker](docs/docker.md) — image, volume, and compose notes
- [Self-host vs hosted](docs/self-host-vs-hosted.md) — what optional hosting covers
- [Backups](docs/backups.md)
- [Payments (Stripe)](docs/payments.md)
- [Super Intelligent Secretary](docs/sisec.md)
- [Adding a lodge](docs/adding-a-lodge.md) (systemd / multi-instance)
- [Security notes](docs/security.md)
- [Release process](RELEASE.md)
- [Changelog](CHANGELOG.md)

## Development setup

```bash
git clone https://github.com/ncopeland/lodgeware.git
cd lodgeware/apps/web
cp .env.example .env
# Set NEXTAUTH_SECRET (openssl rand -hex 32).
# Optional: ADMIN_PASSWORD to create a bootstrap admin.
# Point LODGEWARE_ROOT at the repo root (the directory that contains tenants/).
# TENANT_SLUG=example
# DATABASE_URL=file:./prisma/dev.db
#   Prisma resolves that relative to apps/web/prisma/, so the file is
#   apps/web/prisma/prisma/dev.db

npm install
npm run db:push
ADMIN_PASSWORD='dev-only-password' npm run db:seed
npm run dev   # http://localhost:3047
```

Never commit `.env` files. Sample tenants in this repository (`example` and `testlodge`) are fictional.

## Configuration

Each lodge has one JSON file: `tenants/<slug>.json`. The running app finds it from `LODGEWARE_ROOT` (or, if that is unset, from `../../tenants` when the cwd is `apps/web`). In production the live copy usually sits in the data directory as `tenant.json`.

Important fields:

- Identity and branding, meeting time, address, mailing address
- `branding.mark` — optional site-relative path to the lodge’s own logo. When omitted, the default LodgeWare mark is used
- `modules` — `trestleboard`, `calendar`, `minutes`, `officers`, `roster`, `dues`, `pipeline`, `tasks`, `chat`, `stripe`, `ai_assistant`, `push`
- `petition` — PDF and/or online form; `feeCheckout` stays off unless Stripe is on
- `payments` — provider env *names* only, never the keys themselves
- `integrations.grandview` — off by default
- `contact.public` — when false, phone and email stay off the public pages

`modules.stripe`, `modules.ai_assistant`, and `modules.push` stay off unless the lodge opts in and supplies its own keys. Web Push needs a VAPID key pair from `npx web-push generate-vapid-keys` (run it in `apps/web`). Set `WEB_PUSH_VAPID_PUBLIC_KEY` and `WEB_PUSH_VAPID_PRIVATE_KEY`. `WEB_PUSH_VAPID_SUBJECT` is optional; when it is omitted, LodgeWare uses the origin of `SITE_URL` or `NEXTAUTH_URL`. See [docs/self-hosting.md](docs/self-hosting.md) and [docs/payments.md](docs/payments.md).

## Upgrading

**Docker:** back up the `/data` volume, pull or build the new image tag, and run `docker compose up -d`. On start, the image runs `prisma migrate deploy`. Details in [docs/self-hosting.md](docs/self-hosting.md) and [docs/docker.md](docs/docker.md).

**systemd / multi-instance host:** `deploy/upgrade.sh` backs up each selected instance, builds in a release directory, runs tests and a release check, flips the `current` symlink, restarts the unit, smokes the instance, and rolls back on failure. See [RELEASE.md](RELEASE.md) and [docs/backups.md](docs/backups.md).

```bash
sudo deploy/upgrade.sh --slug mylodge --ref v0.8.2
```

## Stack

- Next.js 15 (App Router) + React 19 + TypeScript
- Prisma with SQLite (Postgres is not wired up yet)
- NextAuth (email/password; optional Authentik OIDC)
- Docker Compose for self-hosting, or systemd plus a TLS reverse proxy

## Support and hosting

Self-hosting is free. If you would rather have someone else run the server, [Ilion IT](https://ilionit.com) offers optional hosting and support: setup, upgrades, backups, HTTPS certificates, and a person to call when something breaks. A hosted lodge can use a hostname such as `yourlodge.ilionit.com`, or a custom domain. See [docs/self-host-vs-hosted.md](docs/self-host-vs-hosted.md).

Questions about the software, or vulnerability reports, can go to hello@ilionit.com.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md), the [Code of Conduct](CODE_OF_CONDUCT.md), and [SECURITY.md](SECURITY.md). Please report vulnerabilities to hello@ilionit.com, not in a public issue.

## Copyright

Copyright 2026 Nicholas Copeland / Ilion IT.
