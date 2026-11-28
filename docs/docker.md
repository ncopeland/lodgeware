# LodgeWare Docker image

This is the self-host container for a single lodge. The application is stateless except for the `/data` volume, which holds `tenant.json`, `.env`, `dev.db`, and `uploads/`.

The secretary-facing operator guide is [self-hosting.md](self-hosting.md).

Build this image locally for self-hosting. Publishing to a public registry is a separate, approved release step (see `RELEASE.md`).

## One-line quickstart

```bash
docker compose up --build
```

Open http://localhost:3000/ and complete the setup wizard (lodge name, number, admin email and password). Or skip the wizard with environment variables:

```bash
export TENANT_SLUG=mylodge
export LODGE_NAME="My Lodge"
export LODGE_NUMBER=123
export ADMIN_EMAIL=secretary@example.com
export ADMIN_PASSWORD='choose-a-long-password'
docker compose up --build
```

Data persists in the `lodgeware-data` Compose volume. Stripe and the Super Intelligent Secretary stay off; do not copy another lodge's keys into the container.

## Import a lodge archive on first run

Place a LodgeWare export (see `docs/lodge-export.md`) where the container can read it and set `LODGE_IMPORT`:

```bash
docker run --rm -p 3000:3000 \
  -v lodgeware-data:/data \
  -v /path/to/lodge-export.tgz:/import/archive.tgz:ro \
  -e TENANT_SLUG=mylodge \
  -e LODGE_NAME="My Lodge" \
  -e LODGE_NUMBER=123 \
  -e ADMIN_PASSWORD='choose-a-long-password' \
  -e LODGE_IMPORT=/import/archive.tgz \
  lodgeware:local
```

Auth accounts are not imported unless the archive was created with `--include-auth`. A fresh admin user is always created from `ADMIN_EMAIL` / `ADMIN_PASSWORD`. The import runs only when the database has no lodge row yet.

## Optional automatic TLS (Caddy)

```bash
export LODGEWARE_DOMAIN=lodge.example.com
# Point DNS at this machine first.
docker compose --profile caddy up --build
```

Caddy listens on ports 80 and 443 and obtains a Let's Encrypt certificate for `LODGEWARE_DOMAIN`. The app itself still binds to 3000 on the Compose network.

## What the container does on start

1. Ensures `/data` is writable by the non-root `lodgeware` user (uid 1001).
2. If `/data/.env` is missing and `LODGE_NAME` / `ADMIN_PASSWORD` are not set, serves the setup wizard on port 3000, then continues.
3. Writes a unique `NEXTAUTH_SECRET` when one is not provided (the value is not printed).
4. Runs `prisma migrate deploy` against `/data/dev.db`.
5. Optionally imports `LODGE_IMPORT` or `/data/import.tgz` on first run.
6. Seeds the lodge row and admin user if the database is empty.
7. Starts Next.js (`next start`) on port 3000. A Docker `HEALTHCHECK` requests `/`.

## Container upgrades

1. Back up the `/data` volume (copy `dev.db`, `tenant.json`, `.env`, and `uploads/`) before you replace the image.
2. Build or pull the new image tag (see publishing, below).
3. Recreate the container with the **same** `/data` volume (`docker compose up -d` or `docker run` with the same `-v`).
4. On start, the new image runs `prisma migrate deploy` against the existing database, then boots. Do not run `db push`.

If a migration or start fails, keep the previous image tag and the backup, and start that tag again against the restored volume. The application tree is inside the image; only `/data` is replaceable state.

Example (local tag):

```bash
# after a backup of the volume
docker build -t lodgeware:v0.8.0 .
# point compose at the new tag, or:
docker compose up -d
```

## Official image

The published image is `ghcr.io/ncopeland/lodgeware`. CI builds and pushes `:vX.Y.Z` and `:latest` when a `v*` git tag is pushed (see `.github/workflows/docker.yml` and `RELEASE.md`). Do not push an image from a host that also holds lodge data or production `.env` files.

A published image must not contain `.env` files, `NEXTAUTH_SECRET` values, admin passwords, or a lodge's payment or mail keys. The Dockerfile copies only the built application and the example `tenants/` files.

Until you pull a published tag, build locally:

```bash
docker build -t lodgeware:local .
```
