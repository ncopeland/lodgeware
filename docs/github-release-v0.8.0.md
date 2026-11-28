## LodgeWare v0.8.0

First public source release of LodgeWare, a free and open-source website and members portal for Masonic lodges.

### Highlights

- Licensed under GPL-2.0-or-later
- Self-host with Docker Compose (setup wizard, optional Caddy TLS)
- Application features through v0.5.18, including dues voids, refunds and corrections (ledger only), and custom pages in the top menu
- Default LodgeWare branding is an emblem-free “LW” mark; a lodge emblem comes only from that lodge's tenant config
- Sample tenants only (`example`, `testlodge`); no real lodge data in this tree

### Upgrading

- **Docker:** back up the `/data` volume, pull or build `lodgeware:v0.8.0`, recreate the container with the same volume. Migrations run on start. See `docs/docker.md`.
- **systemd:** `deploy/upgrade.sh --slug <slug> --ref v0.8.0` (backs up, migrates, smokes, rolls back on failure). See `RELEASE.md`.

### Changes

See CHANGELOG.md for the full list.

### License

GPL-2.0-or-later.
